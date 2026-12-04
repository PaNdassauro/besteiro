import * as THREE from "three";
import { radiusAt, SPINE_N, spineAt, type Dragon } from "../lib/dragon";
import { kindFor } from "../lib/kinds";
import { NO_OUTLINE_LAYER } from "./ascii";
import { FIGURE_GEO_MATERIAL } from "./obra";
import { setBar } from "./crossbow";
import { scaleTexture } from "./textures";

const RINGS = 40; // anéis do corpo, amostrados sobre a curva da espinha
const RING_FROM = 0.7; // o corpo começa logo atrás do crânio
const WING_T = 4.2; // onde as asas prendem, em unidades de vértebra
const FRONT_LEGS = 9; // índice do anel das pernas da frente
const HIND_LEGS = 21;

// ---- asa ---------------------------------------------------------------------
const SHOULDER = new THREE.Vector3(0.75, 0.45, 0.3);
const BODY_REAR = new THREE.Vector3(0.4, 0.0, -4.4); // onde a membrana volta pro corpo
const HUMERUS = new THREE.Vector3(0.8, 0.15, 0.55).normalize();
const FOREARM = new THREE.Vector3(0.86, 0.0, -0.5).normalize();
const L_HUMERUS = 2.7;
const L_FOREARM = 3.1;
const FINGERS = [
  { len: 5.6, angle: -0.12 },
  { len: 5.3, angle: 0.36 },
  { len: 4.5, angle: 0.86 },
  { len: 3.3, angle: 1.38 },
];
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

export type WingPose = {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  tips: THREE.Vector3[];
  rear: THREE.Vector3;
};

/**
 * Esqueleto da asa direita (+X pra fora, +Z pra cabeça) no espaço do ombro.
 * `flap`: ângulo de batida (rad, positivo sobe). `fold`: 0 aberta … 1 recolhida.
 * A ponta bate mais que o braço, e recolher fecha os dedos como um leque.
 */
export function wingPose(flap: number, fold: number): WingPose {
  const f = Math.min(1, Math.max(0, fold));
  const elbow = HUMERUS.clone()
    .applyAxisAngle(AXIS_Y, f * 0.5)
    .applyAxisAngle(AXIS_Z, flap)
    .multiplyScalar(L_HUMERUS)
    .add(SHOULDER);
  const wrist = FOREARM.clone()
    .applyAxisAngle(AXIS_Y, f * 1.0)
    .applyAxisAngle(AXIS_Z, flap * 1.25)
    .multiplyScalar(L_FOREARM)
    .add(elbow);
  const spread = 1 - 0.55 * f;
  const tips = FINGERS.map(({ len, angle }) =>
    new THREE.Vector3(1, 0, 0)
      .applyAxisAngle(AXIS_Y, angle * spread + f * 1.5)
      .applyAxisAngle(AXIS_Z, flap * 1.45)
      .multiplyScalar(len)
      .add(wrist),
  );
  return { shoulder: SHOULDER.clone(), elbow, wrist, tips, rear: BODY_REAR.clone() };
}

/** Triângulos da membrana (33 vértices), com a borda de trás recortada entre os dedos. */
function membraneTriangles(p: WingPose): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const scallop = (a: THREE.Vector3, b: THREE.Vector3, pull: number) => a.clone().add(b).multiplyScalar(0.5).lerp(p.wrist, pull);
  out.push(p.shoulder, p.elbow, p.wrist); // borda da frente
  out.push(p.shoulder, p.rear, p.elbow);
  out.push(p.elbow, p.rear, p.wrist);
  const last = p.tips[p.tips.length - 1];
  const mid = scallop(last, p.rear, 0.2);
  out.push(p.wrist, p.rear, mid, p.wrist, mid, last);
  for (let i = 0; i + 1 < p.tips.length; i++) {
    const m = scallop(p.tips[i], p.tips[i + 1], 0.22);
    out.push(p.wrist, p.tips[i + 1], m, p.wrist, m, p.tips[i]);
  }
  return out;
}

// tom por vértice, na ordem de `membraneTriangles`: osso claro → borda escura,
// pra membrana ter desenho em ASCII
const MEMBRANE_TONES = [
  ...[1, 1, 1, 1, 0.55, 1, 1, 0.55, 1],
  ...[1, 0.55, 0.4, 1, 0.4, 0.75],
  ...FINGERS.slice(1).flatMap(() => [1, 0.75, 0.4, 1, 0.4, 0.75]),
];
const CLAW_DIR = new THREE.Vector3(0.3, 0.2, 1).normalize();

type Wing = { bones: THREE.Mesh[]; claw: THREE.Mesh };
type Leg = { thigh: THREE.Group; knee: THREE.Group };

/**
 * O dragão desenhado: só lê o estado da simulação (espinha, rosto, boca, modo) e posa
 * o modelo. Nenhuma regra de jogo mora aqui.
 */
export class DragonModel {
  readonly group = new THREE.Group();
  private skin = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, map: scaleTexture() });
  private bone = new THREE.MeshLambertMaterial({ color: 0xf4e4b8, flatShading: true });
  private belly = new THREE.MeshLambertMaterial({ color: 0xe8c890, flatShading: true });
  private membrane = new THREE.MeshLambertMaterial({
    color: 0x8a2a58,
    flatShading: true,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  private eye = new THREE.MeshBasicMaterial({ color: 0xffd020 });
  private rings: THREE.Group[] = [];
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
  private tongue = new THREE.Group();
  private wingRoot = new THREE.Group();
  private membraneGeo = new THREE.BufferGeometry();
  private wings: Wing[] = [];
  private legs: Leg[] = [];
  private flapPhase = 0;
  private landK = 0;

  constructor() {
    this.buildBody();
    this.buildHead();
    this.buildWings();
    this.group.add(this.head, this.wingRoot);
    // no mundo aberto o dragão é figura: o filtro abre um aro de papel que o separa da serra e das nuvens
    // (a arena antiga, com o outro filtro, ignora isso)
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.layers.mask === 1) o.userData.geoMaterial = FIGURE_GEO_MATERIAL;
    });
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  private buildBody(): void {
    const bodyGeo = new THREE.IcosahedronGeometry(1, 1);
    const plateGeo = new THREE.BoxGeometry(1, 1, 1);
    const spikeGeo = new THREE.ConeGeometry(0.5, 1, 4).translate(0, 0.5, 0);
    const step = ((SPINE_N - 1 - RING_FROM) / (RINGS - 1)) * 1.5; // metros entre anéis
    for (let j = 0; j < RINGS; j++) {
      const r = radiusAt(this.ringT(j));
      const ring = new THREE.Group();
      const body = this.mesh(bodyGeo, this.skin, ring);
      body.scale.set(r, r * 0.92, Math.max(step * 1.5, r * 0.55));
      // ventre: placas claras, uma por anel
      const plate = this.mesh(plateGeo, this.belly, ring, 0, -r * 0.72, 0);
      plate.scale.set(r * 1.15, r * 0.4, step * 0.82);
      // crista dorsal: espinho alto e baixo alternados, maiores no dorso
      const tall = j % 2 === 0;
      const spike = this.mesh(spikeGeo, this.bone, ring, 0, r * 0.8, 0);
      spike.scale.set(r * 0.42, r * (tall ? 1.25 : 0.6) + 0.15, r * 0.5);
      spike.rotation.x = -0.35; // inclinado pra trás
      // espinhos laterais a cada três anéis
      if (j % 3 === 1) {
        for (const sx of [-1, 1]) {
          const side = this.mesh(spikeGeo, this.bone, ring, sx * r * 0.85, r * 0.15, 0);
          side.scale.set(r * 0.25, r * 0.6, r * 0.3);
          side.rotation.z = -sx * 1.25;
        }
      }
      if (j === FRONT_LEGS || j === HIND_LEGS) this.buildLegs(ring, r, j === HIND_LEGS ? 1.15 : 1);
      this.rings.push(ring);
      this.group.add(ring);
    }
    // cauda: lâmina em espada com dois ganchos
    const tail = this.rings[RINGS - 1];
    const blade = this.mesh(new THREE.ConeGeometry(1, 1, 3), this.bone, tail, 0, 0, -1.9);
    blade.rotation.x = -Math.PI / 2;
    blade.scale.set(2.3, 3.2, 0.5);
    for (const sx of [-1, 1]) {
      const hook = this.mesh(spikeGeo, this.bone, tail, sx * 0.5, 0, -0.5);
      hook.scale.set(0.35, 1.6, 0.35);
      hook.rotation.z = -sx * 1.9;
    }
  }

  private buildLegs(ring: THREE.Group, r: number, size: number): void {
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(sx * r * 0.78, -r * 0.3, 0);
      hip.rotation.z = sx * 0.3;
      hip.scale.setScalar(size);
      // massa do ombro/quadril
      const haunch = this.mesh(new THREE.IcosahedronGeometry(0.6, 0), this.skin, hip);
      haunch.scale.set(0.9, 1.1, 1.2);
      const thigh = new THREE.Group();
      this.mesh(new THREE.BoxGeometry(0.5, 1.6, 0.65).translate(0, -0.8, 0), this.skin, thigh);
      const knee = new THREE.Group();
      knee.position.y = -1.6;
      this.mesh(new THREE.BoxGeometry(0.34, 1.5, 0.4).translate(0, -0.75, 0), this.skin, knee);
      this.mesh(new THREE.ConeGeometry(0.16, 0.5, 4), this.bone, knee, 0, 0.1, -0.25).rotation.x = -2.2; // esporão
      const foot = new THREE.Group();
      foot.position.y = -1.5;
      this.mesh(new THREE.BoxGeometry(0.5, 0.22, 0.6), this.skin, foot, 0, 0, 0.15);
      for (const cx of [-0.2, 0, 0.2]) {
        const claw = this.mesh(new THREE.ConeGeometry(0.09, 0.6, 4), this.bone, foot, cx, -0.1, 0.6);
        claw.rotation.x = 1.9;
        claw.rotation.z = -cx * 1.2;
      }
      knee.add(foot);
      thigh.add(knee);
      hip.add(thigh);
      ring.add(hip);
      this.legs.push({ thigh, knee });
    }
  }

  private buildHead(): void {
    const h = this.head;
    const box = (w: number, hh: number, d: number, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) =>
      this.mesh(new THREE.BoxGeometry(w, hh, d), mat, parent, x, y, z);
    const cone = (r: number, len: number, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) =>
      this.mesh(new THREE.ConeGeometry(r, len, 5), mat, parent, x, y, z);
    const dark = new THREE.MeshBasicMaterial({ color: 0x050505 });

    // crânio, focinho em dois degraus (afunila), ponta do nariz
    box(1.9, 1.3, 1.9, this.skin, h, 0, 0, 0);
    box(1.45, 0.95, 1.5, this.skin, h, 0, -0.05, 1.6);
    box(1.05, 0.72, 1.3, this.skin, h, 0, -0.12, 2.9);
    cone(0.2, 0.7, this.bone, h, 0, 0.4, 3.25).rotation.x = 0.5; // chifre do nariz
    for (const sx of [-1, 1]) {
      box(0.16, 0.12, 0.2, dark, h, sx * 0.3, 0.2, 3.5); // narinas
      // sobrancelha óssea e placa da bochecha
      const brow = box(0.95, 0.26, 1.3, this.bone, h, sx * 0.62, 0.72, 0.55);
      brow.rotation.z = -sx * 0.28;
      brow.rotation.y = sx * 0.12;
      box(0.3, 0.95, 1.4, this.skin, h, sx * 1.0, -0.2, 0.1);
      // olho com pupila em fenda
      const eye = this.mesh(new THREE.IcosahedronGeometry(0.25, 1), this.eye, h, sx * 0.86, 0.38, 0.8);
      eye.layers.set(NO_OUTLINE_LAYER);
      box(0.07, 0.34, 0.12, dark, h, sx * 1.08, 0.38, 0.86).layers.set(NO_OUTLINE_LAYER);
      // chifre principal em duas peças (curva pra cima) e chifre menor de lado
      const horn = cone(0.3, 1.7, this.bone, h, sx * 0.72, 1.0, -0.9);
      horn.rotation.set(-1.15, 0, -sx * 0.2);
      const tip = cone(0.19, 1.5, this.bone, h, sx * 0.84, 2.0, -2.0);
      tip.rotation.set(-0.45, 0, -sx * 0.15);
      const small = cone(0.2, 1.3, this.bone, h, sx * 1.15, 0.35, -0.95);
      small.rotation.set(-1.4, 0, -sx * 0.7);
      // crista lateral: leque de membrana com três raios
      const root = new THREE.Vector3(sx * 1.05, 0.1, -0.5);
      const rays = [
        new THREE.Vector3(sx * 2.7, 1.0, -1.7),
        new THREE.Vector3(sx * 2.9, 0.0, -2.1),
        new THREE.Vector3(sx * 2.2, -1.0, -1.7),
      ];
      const frill = new THREE.BufferGeometry().setFromPoints([root, rays[0], rays[1], root, rays[1], rays[2]]);
      frill.setAttribute("color", new THREE.Float32BufferAttribute([1, 1, 1, 0.5, 0.5, 0.5, 0.7, 0.7, 0.7, 1, 1, 1, 0.7, 0.7, 0.7, 0.5, 0.5, 0.5], 3));
      frill.computeVertexNormals();
      h.add(new THREE.Mesh(frill, this.membrane));
      for (const ray of rays) {
        const spine = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.bone);
        setBar(spine, root, ray, 0.1);
        h.add(spine);
      }
    }
    // crista de espinhos no topo, da testa pra nuca
    for (let k = 0; k < 6; k++) {
      const s = cone(0.15, 0.6 + k * 0.16, this.bone, h, 0, 0.75 + k * 0.03, 0.6 - k * 0.32);
      s.rotation.x = -0.5 - k * 0.08;
    }
    // presas de cima: duas grandes na frente, fileira atrás
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const big = k >= 5;
        const t = cone(big ? 0.11 : 0.075, big ? 0.7 : 0.38, this.bone, h, sx * (big ? 0.42 : 0.6 - k * 0.02), big ? -0.72 : -0.6, 1.1 + k * 0.36);
        t.rotation.x = Math.PI;
      }
    }

    // mandíbula: articula atrás; dentes, barbela de espinhos e língua bifurcada
    this.jaw.position.set(0, -0.55, 0.0);
    box(1.3, 0.34, 1.6, this.skin, this.jaw, 0, 0, 0.9);
    box(0.95, 0.28, 1.5, this.skin, this.jaw, 0, 0, 2.35);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 6; k++) cone(0.07, 0.34, this.bone, this.jaw, sx * (0.52 - k * 0.02), 0.3, 0.7 + k * 0.4);
      box(0.22, 0.5, 0.9, this.skin, this.jaw, sx * 0.72, 0.1, 0.2); // músculo do queixo
    }
    for (let k = 0; k < 4; k++) {
      const s = cone(0.11, 0.7 - k * 0.1, this.bone, this.jaw, 0, -0.4, 0.5 + k * 0.5);
      s.rotation.x = Math.PI - 0.5;
    }
    const tongueMat = new THREE.MeshLambertMaterial({ color: 0xff5a80, flatShading: true });
    box(0.34, 0.07, 2.2, tongueMat, this.tongue, 0, 0, 1.1);
    for (const sx of [-1, 1]) box(0.14, 0.06, 0.6, tongueMat, this.tongue, sx * 0.14, 0, 2.4).rotation.y = sx * 0.35;
    this.tongue.position.set(0, 0.2, 0.3);
    this.jaw.add(this.tongue);
    // brasa na garganta, acesa no sopro
    this.glow.position.set(0, -0.3, 1.9);
    this.glow.layers.set(NO_OUTLINE_LAYER);
    h.add(this.glow);
    h.add(this.jaw);
  }

  private buildWings(): void {
    const start = membraneTriangles(wingPose(0, 0));
    this.membraneGeo.setFromPoints(start);
    this.membraneGeo.setAttribute("color", new THREE.Float32BufferAttribute(MEMBRANE_TONES.flatMap((t) => [t, t, t]), 3));
    const unit = new THREE.BoxGeometry(1, 1, 1);
    for (const side of [1, -1]) {
      const wing = new THREE.Group();
      wing.scale.x = side; // a esquerda é a direita espelhada
      const sheet = new THREE.Mesh(this.membraneGeo, this.membrane);
      sheet.frustumCulled = false; // a geometria muda todo quadro
      wing.add(sheet);
      const bones = Array.from({ length: 2 + FINGERS.length }, () => this.mesh(unit, this.bone, wing));
      const claw = this.mesh(new THREE.ConeGeometry(0.16, 0.9, 4).rotateX(Math.PI / 2), this.bone, wing); // garra do polegar
      claw.quaternion.setFromUnitVectors(AXIS_Z, CLAW_DIR);
      this.wings.push({ bones, claw });
      this.wingRoot.add(wing);
    }
    // massa dos ombros, onde a asa prende
    for (const sx of [-1, 1]) {
      const shoulder = this.mesh(new THREE.IcosahedronGeometry(0.75, 0), this.skin, this.wingRoot, sx * 0.7, 0.4, 0.3);
      shoulder.scale.set(1, 0.9, 1.4);
    }
  }

  private ringT(j: number): number {
    return RING_FROM + (j / (RINGS - 1)) * (SPINE_N - 1 - RING_FROM);
  }

  update(d: Dragon, clock: number, dt: number): void {
    const dead = d.mode === "dead";
    const kind = kindFor(d.level);
    this.skin.color.set(dead ? 0x5a5a5a : d.enraged ? kind.fury : kind.color);
    this.skin.emissive.setScalar(Math.min(0.4, d.flash * 4));
    this.membrane.color.set(dead ? 0x3a3a3a : kind.wing);
    this.eye.color.set(dead ? 0x222222 : d.enraged ? 0xffffff : 0xffd020);

    // cabeça
    const h = d.spine[0];
    this.head.position.set(h.x, h.y, h.z);
    this.head.lookAt(h.x + d.face.x, h.y + d.face.y, h.z + d.face.z);
    const open = dead ? 0.45 : d.mouth;
    this.jaw.rotation.x = open * 0.75;
    this.tongue.rotation.x = -open * 0.35;
    this.tongue.rotation.y = dead ? 0.5 : Math.sin(clock * 9) * 0.15 * open;
    this.glow.visible = d.mode === "breath" || d.mode === "breathTell";
    this.glow.scale.setScalar(d.mouth * (0.8 + 0.4 * Math.sin(clock * 40)));

    // corpo: anéis sobre a curva, cada um olhando pro anterior
    let prev = spineAt(d.spine, this.ringT(0) - 0.3);
    for (let j = 0; j < RINGS; j++) {
      const p = spineAt(d.spine, this.ringT(j));
      const ring = this.rings[j];
      ring.position.set(p.x, p.y, p.z);
      ring.lookAt(prev.x, prev.y, prev.z);
      prev = p;
    }

    // pernas: recolhidas no voo, estendidas no pouso
    const landing = d.mode === "slamLanded" || d.mode === "slamDive" || dead;
    this.landK += ((landing ? 1 : 0) - this.landK) * (1 - Math.exp(-6 * dt));
    const paddle = Math.sin(clock * 3) * 0.08 * (1 - this.landK);
    for (const leg of this.legs) {
      leg.thigh.rotation.x = 1.1 + (0.35 - 1.1) * this.landK + paddle;
      leg.knee.rotation.x = -2.0 + (-0.9 + 2.0) * this.landK;
    }

    // asas
    const at = spineAt(d.spine, WING_T);
    const ahead = spineAt(d.spine, WING_T - 1);
    this.wingRoot.position.set(at.x, at.y, at.z);
    this.wingRoot.lookAt(ahead.x, ahead.y, ahead.z);
    const diving = d.mode === "swoop" || d.mode === "slamDive";
    const landed = d.mode === "slamLanded";
    this.flapPhase += dt * (diving ? 0 : landed ? 2.5 : d.mode === "circle" ? 6 : 8);
    const beat = Math.sin(this.flapPhase);
    const rising = Math.max(0, Math.cos(this.flapPhase)); // subindo, a asa recolhe um pouco
    const flap = dead ? -0.25 : diving ? 0.3 : landed ? 0.85 + beat * 0.12 : beat * 0.6 + 0.12;
    const fold = dead ? 0.9 : diving ? 0.62 : landed ? 0.55 : 0.08 + rising * 0.3;
    this.poseWings(wingPose(flap, fold));
  }

  private poseWings(p: WingPose): void {
    const pos = this.membraneGeo.getAttribute("position") as THREE.BufferAttribute;
    membraneTriangles(p).forEach((v, i) => pos.setXYZ(i, v.x, v.y, v.z));
    pos.needsUpdate = true;
    this.membraneGeo.computeVertexNormals();
    for (const wing of this.wings) {
      setBar(wing.bones[0], p.shoulder, p.elbow, 0.34);
      setBar(wing.bones[1], p.elbow, p.wrist, 0.28);
      p.tips.forEach((tip, i) => setBar(wing.bones[2 + i], p.wrist, tip, 0.17));
      wing.claw.position.copy(p.wrist).addScaledVector(CLAW_DIR, 0.4);
    }
  }
}
