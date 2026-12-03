import * as THREE from "three";
import { buildLut, CHARSET, LUT_SIZE } from "../lib/glyphs";

const ATLAS_COLS = 16;
const ATLAS_ROWS = Math.ceil(CHARSET.length / ATLAS_COLS);
const GW = 48;
const GH = 80;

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
uniform sampler2D tAtlas;
uniform sampler2D tLut;
uniform vec2 grid;
uniform vec2 atlasGrid;
uniform vec4 edgeIdx; // índices de | \\ - /
uniform float edges;
uniform float hurt;
varying vec2 vUv;

const float PI = 3.14159265;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// o alvo tem 2x2 texels por célula: amostrar no centro, com filtro linear, dá a média
vec3 sceneAt(vec2 cell) {
  return texture2D(tScene, (cell + 0.5) / grid).rgb;
}

float value(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float lum = max(dot(c, vec3(0.299, 0.587, 0.114)), mx * 0.75);
  return pow(clamp(lum, 0.0, 1.0), 0.55);
}

float glyph(float idx, vec2 cu) {
  float col = mod(idx, atlasGrid.x);
  float row = floor(idx / atlasGrid.x);
  vec2 q = clamp(cu, 0.0, 1.0);
  return texture2D(tAtlas, vec2((col + q.x) / atlasGrid.x, 1.0 - (row + 1.0 - q.y) / atlasGrid.y)).r;
}

void main() {
  vec2 g = vUv * grid;
  vec2 cell = floor(g);
  vec2 cu = fract(g);
  vec3 c = sceneAt(cell);
  float v = value(c);

  // tremor fixo por célula: tons iguais sorteiam glifos vizinhos de tinta, e a
  // superfície ganha grão em vez de fileiras do mesmo caractere. O preto fica preto.
  float vj = clamp(v + (hash(cell) - 0.5) * 0.09 * smoothstep(0.03, 0.2, v), 0.0, 1.0);
  float idx = floor(texture2D(tLut, vec2(vj, 0.5)).r * 255.0 + 0.5);
  float bright = v;

  // contorno: onde o brilho muda de repente, o glifo vira um traço na direção da borda
  if (edges > 0.5) {
    float l = value(sceneAt(cell + vec2(-1.0, 0.0)));
    float r = value(sceneAt(cell + vec2(1.0, 0.0)));
    float u = value(sceneAt(cell + vec2(0.0, 1.0)));
    float d = value(sceneAt(cell + vec2(0.0, -1.0)));
    vec2 gr = vec2(r - l, u - d);
    if (length(gr) > 0.3 && v > 0.1) {
      float t = mod(atan(gr.y, gr.x) + PI, PI);
      float s = mod(floor(t / (PI / 4.0) + 0.5), 4.0);
      idx = s < 0.5 ? edgeIdx.x : s < 1.5 ? edgeIdx.y : s < 2.5 ? edgeIdx.z : edgeIdx.w;
      bright = max(v, max(max(l, r), max(u, d)));
    }
  }

  float mx = max(c.r, max(c.g, c.b));
  vec3 tint = mx > 1e-4 ? c / mx : vec3(1.0);
  // satura: a cor da célula manda no glifo, o brilho só escolhe qual glifo e quão aceso
  tint = pow(tint, vec3(1.5)) * (0.4 + 0.6 * bright);
  // leve aberração cromática, como letra em tubo
  vec3 m = vec3(glyph(idx, cu + vec2(0.025, 0.0)), glyph(idx, cu), glyph(idx, cu - vec2(0.025, 0.0)));
  vec3 col = tint * m;
  float k = dot(col, vec3(0.4));
  col = mix(col, vec3(k * 2.2, k * 0.25, k * 0.2), hurt);
  gl_FragColor = vec4(vec3(0.02, 0.022, 0.04) + col, 1.0);
}`;

const glyphIndex = (ch: string): number => CHARSET.indexOf(ch);

/** Renderiza a cena num alvo pequeno e converte cada célula num glifo colorido. */
export class AsciiPass {
  private target = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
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
        tAtlas: { value: atlas },
        tLut: { value: lut },
        grid: { value: new THREE.Vector2(1, 1) },
        atlasGrid: { value: new THREE.Vector2(ATLAS_COLS, ATLAS_ROWS) },
        edgeIdx: { value: new THREE.Vector4(glyphIndex("|"), glyphIndex("\\"), glyphIndex("-"), glyphIndex("/")) },
        edges: { value: 1 },
        hurt: { value: 0 },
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
    (this.material.uniforms.grid.value as THREE.Vector2).set(cols, rows);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, hurt: number): void {
    this.material.uniforms.hurt.value = hurt;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }
}
