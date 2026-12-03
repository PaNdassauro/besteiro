import * as THREE from "three";

const Z = new THREE.Vector3(0, 0, 1);

/** Barra entre dois pontos no espaço local do pai (caixa unitária esticada em Z). */
export function setBar(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, thick: number): void {
  const d = b.clone().sub(a);
  const l = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(Z, d.normalize());
  mesh.scale.set(thick, thick, l);
}

// geometria do arco: três segmentos por lado, cada um mais fino, curvando pra trás
const LIMB_ROOT = new THREE.Vector3(0.09, 0.03, -0.5);
const LIMB_LEN = [0.25, 0.21, 0.17];
const LIMB_TURN = [0.55, 1.15, 0.75]; // quanto da curvatura cada segmento leva (o último recurva)
const BEND_LOOSE = 0.1;
const BEND_DRAWN = 0.42;
const NUT_Z = 0.12; // onde a corda trava quando armada
const STRING_Y = 0.1;

/** Ângulo acumulado (rad, varrendo pra trás) de cada segmento pra uma curvatura. */
export function limbAngles(bend: number): number[] {
  return LIMB_TURN.map((k) => bend * k);
}

/** Ponta do braço direito no espaço da besta. O esquerdo é o espelho em X. */
export function limbTip(bend: number): { x: number; z: number } {
  let x = LIMB_ROOT.x;
  let z = LIMB_ROOT.z;
  limbAngles(bend).forEach((a, i) => {
    x += Math.cos(a) * LIMB_LEN[i];
    z += Math.sin(a) * LIMB_LEN[i];
  });
  return { x, z };
}

/** Curvatura do arco pra um progresso de recarga (0 recém-disparada → 1 armada). */
export function bendFor(reloadP: number): number {
  return BEND_LOOSE + (BEND_DRAWN - BEND_LOOSE) * Math.min(1, Math.max(0, reloadP));
}

function woodTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (!g) throw new Error("sem canvas 2d pra madeira");
  let seed = 77;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let x = 0; x < 128; x += 3) {
    const v = 90 + Math.floor(rnd() * 150);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 3, 128);
  }
  // nós da madeira
  for (let i = 0; i < 5; i++) {
    g.fillStyle = "#333";
    g.beginPath();
    g.ellipse(rnd() * 128, rnd() * 128, 5, 12, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Arbalesta pesada em primeira pessoa (-Z é pra frente). Só desenho: recebe o progresso
 * da recarga e posa arco, corda, virote e manivela.
 */
export class Crossbow {
  readonly group = new THREE.Group();
  private limbs: THREE.Object3D[][] = [];
  private stringL: THREE.Mesh;
  private stringR: THREE.Mesh;
  private bolt = new THREE.Group();
  private crank = new THREE.Group();
  private lever: THREE.Mesh;
  private shaftMat: THREE.MeshLambertMaterial;

  constructor() {
    const lit = (color: number, map?: THREE.Texture) =>
      new THREE.MeshLambertMaterial({ color, map, flatShading: true, fog: false });
    const wood = lit(0xb98a55, woodTexture());
    const steel = lit(0x9aa6b4);
    const iron = lit(0x4a5058);
    const brass = lit(0xe0b860);
    const cord = lit(0xf0e6c8);
    const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      return mesh;
    };
    const rivetGeo = new THREE.IcosahedronGeometry(0.014, 0);
    const rivet = (x: number, y: number, z: number) => {
      const r = new THREE.Mesh(rivetGeo, brass);
      r.position.set(x, y, z);
      this.group.add(r);
    };

    // coronha gorda: corpo, barriga embaixo, bochecha e soleira
    box(0.17, 0.15, 0.95, wood, 0, 0, 0);
    box(0.13, 0.08, 0.5, wood, 0, -0.1, 0.1); // barriga
    box(0.2, 0.2, 0.2, wood, 0, -0.03, 0.42); // bochecha
    box(0.22, 0.24, 0.05, iron, 0, -0.03, 0.54); // soleira de ferro
    // canaleta do virote: dois trilhos claros em cima
    box(0.03, 0.02, 0.62, steel, 0.045, 0.085, -0.17);
    box(0.03, 0.02, 0.62, steel, -0.045, 0.085, -0.17);
    // cintas de ferro com rebites
    for (const z of [-0.36, -0.14, 0.2]) {
      box(0.19, 0.17, 0.045, iron, 0, 0, z);
      for (const sx of [-1, 1]) {
        rivet(sx * 0.06, 0.09, z);
        rivet(sx * 0.098, 0.04, z);
        rivet(sx * 0.098, -0.04, z);
      }
    }

    // bloco do arco: ferro maciço, amarrado em X com corda
    box(0.26, 0.2, 0.13, iron, 0, 0.02, -0.5);
    box(0.28, 0.05, 0.15, steel, 0, 0.13, -0.5);
    for (const sx of [-1, 1]) {
      const lash = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), cord);
      setBar(lash, new THREE.Vector3(sx * 0.14, 0.12, -0.56), new THREE.Vector3(-sx * 0.14, -0.08, -0.56), 0.026);
      const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.15), cord);
      wrap.position.set(sx * 0.105, 0.02, -0.5);
      this.group.add(lash, wrap);
    }

    // estribo: argola grossa na frente
    const stirrup = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 5, 12), steel);
    stirrup.position.set(0, 0.02, -0.66);
    stirrup.rotation.x = Math.PI / 2;
    this.group.add(stirrup);

    // arco: cadeia de três segmentos por lado; o esquerdo é o direito espelhado
    for (const side of [1, -1]) {
      const mirror = new THREE.Group();
      mirror.scale.x = side;
      const chain: THREE.Object3D[] = [];
      let parent: THREE.Object3D = mirror;
      let at = LIMB_ROOT.clone();
      LIMB_LEN.forEach((len, i) => {
        const joint = new THREE.Group();
        joint.position.copy(at);
        const t = 1 - i * 0.24;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.11 * t, 0.075 * t), steel);
        seg.position.x = len / 2;
        const binding = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.13 * t, 0.095 * t), i ? cord : brass);
        binding.position.x = i ? 0.02 : len * 0.55;
        joint.add(seg, binding);
        parent.add(joint);
        chain.push(joint);
        parent = joint;
        at = new THREE.Vector3(len, 0, 0);
      });
      // ponteira onde a corda engata
      const nock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.07), brass);
      nock.position.x = LIMB_LEN[2];
      parent.add(nock);
      this.limbs.push(chain);
      this.group.add(mirror);
    }

    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.stringL = new THREE.Mesh(unit, cord);
    this.stringR = new THREE.Mesh(unit, cord);
    this.group.add(this.stringL, this.stringR);

    // noz (a trava), mira traseira em V e mira dianteira em argola
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 8).rotateZ(Math.PI / 2), brass);
    nut.position.set(0, 0.08, NUT_Z + 0.03);
    this.group.add(nut);
    box(0.02, 0.07, 0.02, steel, 0.035, 0.13, 0.26);
    box(0.02, 0.07, 0.02, steel, -0.035, 0.13, 0.26);
    const frontSight = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 4, 10), steel);
    frontSight.position.set(0, 0.2, -0.5);
    this.group.add(frontSight);

    // gatilho de alavanca comprida, por baixo
    this.lever = box(0.035, 0.03, 0.34, steel, 0, -0.17, 0.2);
    box(0.03, 0.07, 0.03, steel, 0, -0.14, 0.05);

    // molinete: tambor atravessado com manivelas que giram na recarga
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.3, 8).rotateZ(Math.PI / 2), iron);
    this.crank.add(drum);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.035), steel);
      arm.position.set(sx * 0.17, sx * 0.08, 0);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.11, 6).rotateZ(Math.PI / 2), wood);
      grip.position.set(sx * 0.23, sx * 0.17, 0);
      this.crank.add(arm, grip);
    }
    this.crank.position.set(0, 0.11, 0.42);
    this.group.add(this.crank);

    // virotes de reserva presos na lateral
    for (let i = 0; i < 3; i++) {
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 5).rotateX(Math.PI / 2), cord);
      spare.position.set(-0.105, 0.03 - i * 0.04, 0.02);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.07, 4).rotateX(-Math.PI / 2), steel);
      tip.position.z = -0.24;
      spare.add(tip);
      this.group.add(spare);
    }
    box(0.02, 0.15, 0.04, iron, -0.118, -0.01, 0.1);
    box(0.02, 0.15, 0.04, iron, -0.118, -0.01, -0.08);

    // virote armado: haste grossa, ponta de ferro, três penas
    this.shaftMat = lit(0xf0e6c8);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.58, 6).rotateX(Math.PI / 2), this.shaftMat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.13, 4).rotateX(-Math.PI / 2), steel);
    head.position.z = -0.35;
    this.bolt.add(shaft, head);
    const feather = lit(0xd04a30);
    for (let i = 0; i < 3; i++) {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.06, 0.14), feather);
      const a = (i / 3) * Math.PI * 2;
      vane.position.set(Math.sin(a) * 0.035, Math.cos(a) * 0.035, 0.2);
      vane.rotation.z = -a;
      this.bolt.add(vane);
    }
    this.bolt.position.set(0, 0.125, -0.19);
    this.group.add(this.bolt);

    this.pose(1);
  }

  /** `reloadP`: 0 logo após o tiro → 1 armada. `focus`: o virote armado brilha dourado. */
  pose(reloadP: number, focus = false): void {
    this.shaftMat.color.set(focus ? 0xffd040 : 0xf0e6c8);
    this.shaftMat.emissive.set(focus ? 0xaa7a00 : 0x000000);
    const p = Math.min(1, Math.max(0, reloadP));
    const bend = bendFor(p);
    const angles = limbAngles(bend);
    for (const chain of this.limbs) {
      chain.forEach((joint, i) => {
        // rotação em Y negativa leva +X pra trás (+Z)
        joint.rotation.y = -(angles[i] - (i ? angles[i - 1] : 0));
      });
    }
    const tip = limbTip(bend);
    const nut = new THREE.Vector3(0, STRING_Y, tip.z + (NUT_Z - tip.z) * p);
    setBar(this.stringR, new THREE.Vector3(tip.x, LIMB_ROOT.y, tip.z), nut, 0.022);
    setBar(this.stringL, new THREE.Vector3(-tip.x, LIMB_ROOT.y, tip.z), nut, 0.022);

    this.crank.rotation.x = p * Math.PI * 4; // duas voltas de manivela por recarga
    this.lever.rotation.x = p < 0.15 ? 0.35 * (1 - p / 0.15) : 0; // o gatilho volta depois do tiro
    // o virote entra na canaleta no fim da recarga, deslizando de trás
    const seat = Math.min(1, Math.max(0, (p - 0.7) / 0.3));
    this.bolt.visible = seat > 0;
    this.bolt.position.z = -0.19 + (1 - seat) * 0.25;
  }
}
