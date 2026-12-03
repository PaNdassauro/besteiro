import * as THREE from "three";
import { buildLut, CHARSET, LUT_SIZE } from "../lib/glyphs";

const ATLAS_COLS = 16;
const ATLAS_ROWS = Math.ceil(CHARSET.length / ATLAS_COLS);
const GW = 48;
const GH = 80;

/** Camada de quem não entra no passe de contorno (estrelas, lua, chamas, faíscas). */
export const NO_OUTLINE_LAYER = 1;

/** Células do canvas pra um tamanho de glifo (px de CSS). Célula ≈ 3:5. */
export function gridFor(width: number, height: number, cellH: number): { cols: number; rows: number } {
  const cellW = cellH * 0.6;
  return { cols: Math.max(8, Math.floor(width / cellW)), rows: Math.max(4, Math.floor(height / cellH)) };
}

/** Desenha os 95 glifos numa grade e mede a tinta de cada um na fonte que o navegador tem. */
function makeAtlas(): { atlas: THREE.CanvasTexture; lut: THREE.DataTexture } {
  const c = document.createElement("canvas");
  c.width = GW * ATLAS_COLS;
  c.height = GH * ATLAS_ROWS;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("sem canvas 2d pro atlas de glifos");
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.font = `bold ${GH * 0.8}px Consolas, "Cascadia Mono", Menlo, monospace`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const inks: number[] = [];
  for (let i = 0; i < CHARSET.length; i++) {
    const x = (i % ATLAS_COLS) * GW;
    const y = Math.floor(i / ATLAS_COLS) * GH;
    g.save();
    g.beginPath();
    g.rect(x, y, GW, GH); // nenhum glifo vaza pro vizinho
    g.clip();
    g.fillText(CHARSET[i], x + GW / 2, y + GH / 2);
    g.restore();
    const px = g.getImageData(x, y, GW, GH).data;
    let ink = 0;
    for (let k = 0; k < px.length; k += 4) ink += px[k];
    inks.push(ink);
  }
  const atlas = new THREE.CanvasTexture(c);
  atlas.minFilter = THREE.LinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;

  const lut = new THREE.DataTexture(buildLut(inks), LUT_SIZE, 1, THREE.RedFormat);
  lut.minFilter = THREE.NearestFilter;
  lut.magFilter = THREE.NearestFilter;
  lut.needsUpdate = true;
  return { atlas, lut };
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tAtlas;
uniform sampler2D tLut;
uniform vec2 grid;
uniform vec2 atlasGrid;
uniform vec4 edgeIdx; // indices dos tracos: vertical, contrabarra, horizontal, barra
uniform vec2 clip; // near, far
uniform float edges;
uniform float hurt;
uniform float danger;
uniform float focus;
uniform float time;
varying vec2 vUv;

const float PI = 3.14159265;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// o alvo tem 2x2 texels por celula: amostrar no centro, com filtro linear, da a media
vec3 sceneAt(vec2 cell) {
  return texture2D(tScene, (cell + 0.5) / grid).rgb;
}

float value(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float lum = max(dot(c, vec3(0.299, 0.587, 0.114)), mx * 0.75);
  return pow(clamp(lum, 0.0, 1.0), 0.55);
}

// 1/profundidade: num plano ela varia em linha reta na tela, entao a segunda derivada
// e zero no chao inteiro e so dispara onde um objeto termina
float invDepth(vec2 cell) {
  float z = texture2D(tDepth, (cell + 0.25) / grid).r;
  float ndc = z * 2.0 - 1.0;
  return (clip.y + clip.x - ndc * (clip.y - clip.x)) / (2.0 * clip.x * clip.y);
}

vec3 normalAt(vec2 cell) {
  vec3 n = texture2D(tNormal, (cell + 0.25) / grid).rgb;
  return dot(n, n) < 0.01 ? vec3(0.0) : normalize(n * 2.0 - 1.0);
}

float glyph(float idx, vec2 cu) {
  float col = mod(idx, atlasGrid.x);
  float row = floor(idx / atlasGrid.x);
  vec2 q = clamp(cu, 0.0, 1.0);
  return texture2D(tAtlas, vec2((col + q.x) / atlasGrid.x, 1.0 - (row + 1.0 - q.y) / atlasGrid.y)).r;
}

// traco perpendicular ao gradiente g
float strokeFor(vec2 g) {
  float t = mod(atan(g.y, g.x) + PI, PI);
  float s = mod(floor(t / (PI / 4.0) + 0.5), 4.0);
  return s < 0.5 ? edgeIdx.x : s < 1.5 ? edgeIdx.y : s < 2.5 ? edgeIdx.z : edgeIdx.w;
}

void main() {
  vec2 g = vUv * grid;
  vec2 cell = floor(g);
  vec2 cu = fract(g);
  vec3 c = sceneAt(cell);
  float v = value(c);

  // tremor fixo por celula: tons iguais sorteiam glifos vizinhos de tinta, e a
  // superficie ganha grao em vez de fileiras do mesmo caractere. O preto fica preto.
  float vj = clamp(v + (hash(cell) - 0.5) * 0.09 * smoothstep(0.03, 0.2, v), 0.0, 1.0);
  float idx = floor(texture2D(tLut, vec2(vj, 0.5)).r * 255.0 + 0.5);
  float bright = v;

  if (edges > 0.5) {
    float wc = invDepth(cell);
    float wl = invDepth(cell + vec2(-1.0, 0.0));
    float wr = invDepth(cell + vec2(1.0, 0.0));
    float wu = invDepth(cell + vec2(0.0, 1.0));
    float wd = invDepth(cell + vec2(0.0, -1.0));
    // silhueta: os vizinhos estao mais longe do que um plano explicaria.
    // So o lado de perto desenha, pra linha ter uma celula de espessura.
    float sil = (4.0 * wc - wl - wr - wu - wd) / max(wc, 1e-5);
    vec3 nc = normalAt(cell);
    vec3 nr = normalAt(cell + vec2(1.0, 0.0));
    vec3 nu = normalAt(cell + vec2(0.0, 1.0));
    // quina: a normal vira de repente (olha so pra direita e pra cima: uma celula)
    float cr = dot(nr, nr) > 0.5 ? 1.0 - dot(nc, nr) : 0.0;
    float cup = dot(nu, nu) > 0.5 ? 1.0 - dot(nc, nu) : 0.0;
    if (sil > 0.3) {
      idx = strokeFor(vec2(wr - wl, wu - wd));
      bright = max(v, 0.8);
    } else if (dot(nc, nc) > 0.5 && max(cr, cup) > 1.05) {
      idx = cr > cup ? edgeIdx.x : edgeIdx.z;
      bright = max(v, 0.55);
    }
  }

  float mx = max(c.r, max(c.g, c.b));
  vec3 tint = mx > 1e-4 ? c / mx : vec3(1.0);
  // satura: a cor da celula manda no glifo, o brilho so escolhe qual glifo e quao aceso
  tint = pow(tint, vec3(1.5)) * (0.4 + 0.6 * bright);
  // leve aberracao cromatica, como letra em tubo
  vec3 m = vec3(glyph(idx, cu + vec2(0.025, 0.0)), glyph(idx, cu), glyph(idx, cu - vec2(0.025, 0.0)));
  vec3 col = tint * m;

  // moldura: vinheta, vermelho pulsando com pouca vida, dourado no foco
  vec2 q = vUv - 0.5;
  float rim = smoothstep(0.25, 0.75, length(q * vec2(1.0, 1.25)));
  col *= 1.0 - 0.45 * rim;
  float k = dot(col, vec3(0.4));
  col = mix(col, vec3(k * 2.4, k * 0.2, k * 0.15), rim * danger * (0.6 + 0.4 * sin(time * 7.0)));
  col = mix(col, vec3(k * 2.2, k * 1.7, k * 0.3), rim * focus * 0.8);
  col = mix(col, vec3(k * 2.2, k * 0.25, k * 0.2), hurt);
  gl_FragColor = vec4(vec3(0.02, 0.022, 0.04) + col, 1.0);
}`;

const glyphIndex = (ch: string): number => CHARSET.indexOf(ch);

export type Frame = { hurt: number; danger: number; focus: number; time: number };

/**
 * Renderiza a cena duas vezes num alvo pequeno (cor; normais + profundidade) e converte
 * cada célula num glifo colorido: brilho escolhe o caractere, silhuetas e quinas viram traços.
 */
export class AsciiPass {
  private target = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  private geo = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(2, 2),
  });
  private normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  private material: THREE.ShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  cols = 1;
  rows = 1;

  constructor() {
    const { atlas, lut } = makeAtlas();
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      uniforms: {
        tScene: { value: this.target.texture },
        tNormal: { value: this.geo.texture },
        tDepth: { value: this.geo.depthTexture },
        tAtlas: { value: atlas },
        tLut: { value: lut },
        grid: { value: new THREE.Vector2(1, 1) },
        atlasGrid: { value: new THREE.Vector2(ATLAS_COLS, ATLAS_ROWS) },
        edgeIdx: { value: new THREE.Vector4(glyphIndex("|"), glyphIndex("\\"), glyphIndex("-"), glyphIndex("/")) },
        clip: { value: new THREE.Vector2(0.05, 600) },
        edges: { value: 1 },
        hurt: { value: 0 },
        danger: { value: 0 },
        focus: { value: 0 },
        time: { value: 0 },
      },
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  get edges(): boolean {
    return this.material.uniforms.edges.value > 0.5;
  }

  set edges(on: boolean) {
    this.material.uniforms.edges.value = on ? 1 : 0;
  }

  setSize(width: number, height: number, cellH: number): void {
    const { cols, rows } = gridFor(width, height, cellH);
    this.cols = cols;
    this.rows = rows;
    this.target.setSize(cols * 2, rows * 2);
    this.geo.setSize(cols * 2, rows * 2);
    (this.material.uniforms.grid.value as THREE.Vector2).set(cols, rows);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: Frame): void {
    const u = this.material.uniforms;
    u.hurt.value = frame.hurt;
    u.danger.value = frame.danger;
    u.focus.value = frame.focus;
    u.time.value = frame.time;
    (u.clip.value as THREE.Vector2).set(camera.near, camera.far);

    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);

    if (this.edges) {
      // segundo passe: só geometria sólida, com normais no lugar da cor
      const background = scene.background;
      scene.background = null;
      scene.overrideMaterial = this.normalMat;
      camera.layers.disable(NO_OUTLINE_LAYER);
      renderer.setRenderTarget(this.geo);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      camera.layers.enable(NO_OUTLINE_LAYER);
      scene.overrideMaterial = null;
      scene.background = background;
    }

    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }
}
