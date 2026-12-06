import * as THREE from "three";
import { AMBIENT_LIGHT, dayK, lightDir, shadowK, SUN_LIGHT, sunDir } from "../../lib/daylight";
import { lightHours } from "../shadowGate";
import { NO_OUTLINE_LAYER, SKY_FLIP, skyPaperAt } from "../obra";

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
    // de dia a nuvem é papel liso num céu pontilhado; de noite, um nada mais claro que o preto.
    // Nunca mais escura que o céu atrás dela: no crepúsculo o tom da nuvem caía abaixo do corte com o céu ainda
    // claro, e ela virava pingo de tinta pendurado no papel (e recortava em babado a faixa escura do zênite)
    col = mix(col, max(col, vec3(mix(0.07, 1.0, day) * lit)), c * smoothstep(0.02, 0.2, d.y) * 0.95);
  }
  // abaixo do horizonte, a cor da névoa
  col = mix(col, horizon * 0.8, smoothstep(0.0, -0.1, d.y));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Ordem de desenho da abóbada: depois de todo opaco (que tem ordem 0), antes do transparente. */
export const SKY_ORDER = 100;
/** O foco da sombra anda em passos de tantos texels do mapa (múltiplo do texel: sem tremida, e o mapa só se refaz a cada passo). */
export const SHADOW_SNAP_TEXELS = 32;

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
  /** Quanto do céu o filtro pinta de papel liso agora (ver `SKY_FLIP`). */
  paper = 1;
  /** Rumo do sol de verdade agora (a luz é presa em altura; este não): o filtro hachura a encosta que lhe dá as costas. */
  readonly sunTrue = new THREE.Vector3(0, 1, 0);
  private tmpA = new THREE.Color();
  private tmpB = new THREE.Color();
  private tmpC = new THREE.Color();
  /** Cores do sol (dia pleno e pôr), criadas uma vez: `update` não aloca. */
  private readonly sunDay = new THREE.Color(0xfff2dc);
  private readonly sunDusk = new THREE.Color(0xffb070);
  /** Rascunhos da âncora da sombra: direção da luz e eixos dela (sem alocar por quadro). */
  private readonly lightDir = new THREE.Vector3();
  private readonly axisX = new THREE.Vector3();
  private readonly axisY = new THREE.Vector3();
  private readonly snapped = new THREE.Vector3();
  /**
   * Em que célula da grade de texels (nos eixos da luz) o mapa de sombra está: enquanto o par não muda,
   * o mapa desenha a mesma imagem (andar ao longo do raio de luz não a move). Com a luz a pino, a posição.
   */
  shadowA = 0;
  shadowB = 0;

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
    // por último entre os opacos: `xyww` o põe no plano distante (profundidade 1) e o teste de profundidade
    // descarta, antes do shader de nuvens, tudo que o relevo e o mato já cobriram
    dome.renderOrder = SKY_ORDER;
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

    // castShadow fica sempre true: ligar/desligar recompila os shaders. De noite zera `shadow.intensity`.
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

  /**
   * Arredonda o foco da sombra pra grade de texels do mapa nos eixos da luz: com o jogador andando, os
   * texels não deslizam e a sombra não treme. Resultado em `snapped`; usa `lightDir` (alvo → luz).
   */
  private snapFocus(focus: THREE.Vector3): void {
    const sc = this.sun.shadow.camera;
    const texel = ((sc.right - sc.left) / this.sun.shadow.mapSize.x) * SHADOW_SNAP_TEXELS;
    this.snapped.copy(focus);
    this.shadowA = focus.x;
    this.shadowB = focus.z;
    // eixos da câmera de luz (mesma conta do lookAt: x = cima × z, y = z × x, z = alvo → luz)
    this.axisY.set(0, 1, 0).cross(this.lightDir);
    const lx = this.axisY.length();
    if (lx < 1e-4 || texel <= 0) return; // luz a pino: sem eixo definido, deixa como está
    this.axisX.copy(this.axisY).multiplyScalar(1 / lx);
    this.axisY.copy(this.lightDir).normalize().cross(this.axisX);
    const a = focus.dot(this.axisX);
    const b = focus.dot(this.axisY);
    this.shadowA = Math.round(a / texel);
    this.shadowB = Math.round(b / texel);
    this.snapped.addScaledVector(this.axisX, this.shadowA * texel - a).addScaledVector(this.axisY, this.shadowB * texel - b);
  }

  update(hours: number, time: number, eye: THREE.Vector3, focus: THREE.Vector3): void {
    const s = sunDir(hours);
    const day = dayK(hours);
    const u = this.mat.uniforms;
    (u.sun.value as THREE.Vector3).set(s.x, s.y, s.z);
    u.day.value = day;
    u.time.value = time;
    // dourado no nascer e no pôr, azul de dia, quase preto à noite
    const dusk = Math.max(0, 1 - Math.abs(s.y) / 0.34) * (s.y > -0.15 ? 1 : 0);
    // de dia o céu é papel: horizonte liso, zênite com um pontilhado ralo. De noite, tinta.
    // na aurora e no crepúsculo o zênite cai pro meio-tom: o céu vira um degradê pontilhado até o horizonte claro
    // o céu clareia antes e escurece depois da luz no chão: no pôr do sol ele ainda é claro
    const sk = Math.min(1, Math.max(0, (s.y + 0.2) / 0.35));
    const skyK = sk * sk * (3 - 2 * sk);
    const zen = this.tmpA.setRGB(0.0, 0.0, 0.004).lerp(this.tmpB.setRGB(0.6, 0.66, 0.74), skyK).multiplyScalar(1 - 0.5 * dusk);
    const hor = this.tmpC.setRGB(0.002, 0.002, 0.004).lerp(this.tmpB.setRGB(0.95, 0.95, 0.93), skyK).lerp(this.tmpB.setRGB(0.75, 0.42, 0.2), dusk * 0.5);
    (u.zenith.value as THREE.Color).copy(zen);
    (u.horizon.value as THREE.Color).copy(hor);
    this.horizon.copy(hor);

    this.group.position.copy(eye);
    (this.stars.material as THREE.PointsMaterial).opacity = 1;
    this.stars.visible = skyK < SKY_FLIP.from;
    this.paper = skyPaperAt(skyK);
    this.sunTrue.set(s.x, s.y, s.z);
    this.moon.position.set(-s.x * 820, Math.max(-200, -s.y * 820 + 120), -s.z * 820 + 200);
    this.moon.visible = this.moon.position.y > -20;

    // luzes: o sol acompanha o jogador pra sombra cobrir o que está perto
    this.sun.intensity = SUN_LIGHT * day;
    this.sun.color.copy(this.sunDay).lerp(this.sunDusk, dusk * 0.7);
    // a luz anda em degraus de ~1° (o disco no céu segue contínuo): senão o mapa de sombra se refaz sem parar
    // e não desce abaixo de LIGHT_MIN_Y: sombra comprida, mas que não cobre o mundo
    const ls = lightDir(lightHours(hours));
    this.lightDir.set(ls.x, ls.y, ls.z).multiplyScalar(220);
    this.snapFocus(focus);
    this.sun.position.copy(this.snapped).add(this.lightDir);
    this.sun.target.position.copy(this.snapped);
    // sem sol não há sombra: intensidade zero (sem mexer em castShadow) e o mapa nem é redesenhado
    // (e com o disco posto e o céu ainda claro a luz segue, sem sombra: ver `shadowK`)
    const cast = day > 0.02 ? shadowK(hours) : 0;
    this.sun.shadow.intensity = cast;
    this.sun.shadow.autoUpdate = cast > 0;
    this.moonLight.intensity = 0.55 * (1 - day);
    this.moonLight.position.set(focus.x - s.x * 200, focus.y + 150, focus.z - s.z * 200);
    this.moonLight.target.position.copy(focus);
    // sombra não é breu: fica em tinta com pontos (o breu de verdade é a noite fechada e o que é escuro)
    this.ambient.intensity = AMBIENT_LIGHT.night + AMBIENT_LIGHT.day * day;
  }
}
