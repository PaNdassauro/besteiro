import * as THREE from "three";
import { dayK, sunDir } from "../../lib/daylight";
import { NO_OUTLINE_LAYER } from "../obra";

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // sempre no fundo
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 sun;
uniform float day;
uniform float time;
uniform vec3 zenith;
uniform vec3 horizon;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(horizon, zenith, pow(h, 0.55));
  // sol: disco duro e halo
  float sd = dot(d, normalize(sun));
  col += vec3(1.0, 0.9, 0.7) * (smoothstep(0.9985, 0.9992, sd) * 2.0 + pow(max(sd, 0.0), 24.0) * 0.35 * (0.3 + 0.7 * day));
  // nuvens: faixas de fbm projetadas num teto, mais claras do lado do sol
  if (d.y > 0.02) {
    vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(time * 0.004, time * 0.0015);
    float c = smoothstep(0.52, 0.78, fbm(uv));
    float lit = 0.55 + 0.45 * max(sd, 0.0);
    col = mix(col, vec3(mix(0.1, 0.72, day) * lit), c * smoothstep(0.02, 0.2, d.y) * 0.9);
  }
  // abaixo do horizonte, a cor da névoa
  col = mix(col, horizon * 0.8, smoothstep(0.0, -0.1, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Céu inteiro: abóbada, estrelas, lua e as luzes do dia. Segue a câmera. */
export class Sky {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
  readonly moonLight = new THREE.DirectionalLight(0xb8c8ff, 0.5);
  readonly ambient = new THREE.HemisphereLight(0xc8d4ff, 0x6a5a48, 0.6);
  private mat: THREE.ShaderMaterial;
  private stars: THREE.Points;
  private moon: THREE.Mesh;
  /** Cor da névoa/horizonte agora (pra Fog combinar). */
  readonly horizon = new THREE.Color();

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        sun: { value: new THREE.Vector3(0, 1, 0) },
        day: { value: 1 },
        time: { value: 0 },
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
      },
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.mat);
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    dome.layers.set(NO_OUTLINE_LAYER);
    this.group.add(dome);

    const starPos: number[] = [];
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) {
      const th = rnd() * Math.PI * 2;
      const y = rnd() * 0.95 + 0.04;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(th) * r * 850, y * 850, Math.sin(th) * r * 850);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, fog: false }));
    this.stars.layers.set(NO_OUTLINE_LAYER);
    this.stars.frustumCulled = false;
    this.group.add(this.stars);

    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(30, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xf4f0e0, fog: false }),
    );
    this.moon.layers.set(NO_OUTLINE_LAYER);
    this.group.add(this.moon);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -70;
    sc.right = 70;
    sc.top = 70;
    sc.bottom = -70;
    sc.near = 1;
    sc.far = 500;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
  }

  /** Lista do que vai direto na cena (as luzes precisam estar lá, não no grupo que segue a câmera). */
  lights(): THREE.Object3D[] {
    return [this.sun, this.sun.target, this.moonLight, this.moonLight.target, this.ambient];
  }

  update(hours: number, time: number, eye: THREE.Vector3, focus: THREE.Vector3): void {
    const s = sunDir(hours);
    const day = dayK(hours);
    const u = this.mat.uniforms;
    (u.sun.value as THREE.Vector3).set(s.x, s.y, s.z);
    u.day.value = day;
    u.time.value = time;
    // dourado no nascer e no pôr, azul de dia, quase preto à noite
    const dusk = Math.max(0, 1 - Math.abs(s.y) / 0.22) * (s.y > -0.15 ? 1 : 0);
    // escuro de propósito: o céu é pano de fundo; o que acende é o chão ao sol e as nuvens
    const zen = new THREE.Color(0x020306).lerp(new THREE.Color(0x182a48), day);
    const hor = new THREE.Color(0x06070c).lerp(new THREE.Color(0x4a5868), day).lerp(new THREE.Color(0x8a5030), dusk * 0.6);
    (u.zenith.value as THREE.Color).copy(zen);
    (u.horizon.value as THREE.Color).copy(hor);
    this.horizon.copy(hor);

    this.group.position.copy(eye);
    (this.stars.material as THREE.PointsMaterial).opacity = 1;
    this.stars.visible = day < 0.35;
    this.moon.position.set(-s.x * 820, Math.max(-200, -s.y * 820 + 120), -s.z * 820 + 200);
    this.moon.visible = this.moon.position.y > -20;

    // luzes: o sol acompanha o jogador pra sombra cobrir o que está perto
    this.sun.intensity = 2.4 * day;
    this.sun.color.set(0xfff2dc).lerp(new THREE.Color(0xffb070), dusk * 0.7);
    this.sun.position.set(focus.x + s.x * 220, focus.y + Math.max(0.05, s.y) * 220, focus.z + s.z * 220);
    this.sun.target.position.copy(focus);
    this.sun.castShadow = day > 0.02;
    this.moonLight.intensity = 0.55 * (1 - day);
    this.moonLight.position.set(focus.x - s.x * 200, focus.y + 150, focus.z - s.z * 200);
    this.moonLight.target.position.copy(focus);
    this.ambient.intensity = 0.25 + 0.35 * day;
  }
}
