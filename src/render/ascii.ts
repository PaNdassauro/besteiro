import * as THREE from "three";

/** Cobertura 0 → 100%. */
export const RAMP = " .:-=+*#%@";

/** Células do canvas pra um tamanho de glifo (px de CSS). Célula ≈ 3:5. */
export function gridFor(width: number, height: number, cellH: number): { cols: number; rows: number } {
  const cellW = cellH * 0.6;
  return { cols: Math.max(8, Math.floor(width / cellW)), rows: Math.max(4, Math.floor(height / cellH)) };
}

function makeAtlas(): THREE.CanvasTexture {
  const gw = 48;
  const gh = 80;
  const c = document.createElement("canvas");
  c.width = gw * RAMP.length;
  c.height = gh;
  const g = c.getContext("2d");
  if (!g) throw new Error("sem canvas 2d pro atlas de glifos");
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff";
  g.font = `bold ${gh * 0.82}px Consolas, "Cascadia Mono", Menlo, monospace`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i < RAMP.length; i++) g.fillText(RAMP[i], i * gw + gw / 2, gh / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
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
uniform vec2 grid;
uniform float nGlyph;
uniform float hurt;
varying vec2 vUv;

float glyph(float idx, vec2 cu) {
  return texture2D(tAtlas, vec2((idx + clamp(cu.x, 0.0, 1.0)) / nGlyph, clamp(cu.y, 0.0, 1.0))).r;
}

void main() {
  vec2 g = vUv * grid;
  vec2 cell = floor(g);
  vec2 cu = fract(g);
  // o alvo tem 2x2 texels por célula: amostrar no centro, com filtro linear, dá a média
  vec3 c = texture2D(tScene, (cell + 0.5) / grid).rgb;
  float mx = max(c.r, max(c.g, c.b));
  float lum = max(dot(c, vec3(0.299, 0.587, 0.114)), mx * 0.75);
  float v = pow(clamp(lum, 0.0, 1.0), 0.55);
  float idx = floor(v * (nGlyph - 1.0) + 0.5);
  vec3 tint = mx > 1e-4 ? c / mx : vec3(1.0);
  tint = mix(vec3(1.0), tint, 0.85) * (0.4 + 0.6 * v);
  // leve aberração cromática, como letra em tubo
  vec3 m = vec3(glyph(idx, cu + vec2(0.025, 0.0)), glyph(idx, cu), glyph(idx, cu - vec2(0.025, 0.0)));
  vec3 col = tint * m;
  float k = dot(col, vec3(0.4));
  col = mix(col, vec3(k * 2.2, k * 0.25, k * 0.2), hurt);
  gl_FragColor = vec4(vec3(0.035) + col, 1.0);
}`;

/** Renderiza a cena num alvo pequeno e converte cada célula num glifo colorido. */
export class AsciiPass {
  private target = new THREE.WebGLRenderTarget(2, 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  private material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    uniforms: {
      tScene: { value: this.target.texture },
      tAtlas: { value: makeAtlas() },
      grid: { value: new THREE.Vector2(1, 1) },
      nGlyph: { value: RAMP.length },
      hurt: { value: 0 },
    },
  });
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  cols = 1;
  rows = 1;

  constructor() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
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
