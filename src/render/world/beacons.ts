import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { BEACON, type BeaconKind } from "../../lib/world/beacons";
import { CUT_GEO_MATERIAL, NO_OUTLINE_LAYER } from "../obra";
import { Builder } from "../structures";
import { PUFFS, plumeDrift, plumeRadius, plumeRise, SMOKE_DAY, SMOKE_NIGHT } from "./findSigns";
import { GLOW_COLOR } from "./siteMeshes";

/**
 * Os faróis de mata: uma peça alta no miolo de cada mancha de mata densa, mais alta que a copa (o pinheiro alto tem
 * ~14 m e escala até 1,25: ~17,5 m), de silhueta própria. Os dados (onde, que tipo, topo e alcance) moram em
 * `lib/world/beacons.ts` e em `WAYMARKS` (campo `beacon`); aqui só o desenho:
 * - arvore: árvore morta descascada e clara, de 20 m, com galhos secos (papel contra o céu de tinta);
 * - totem: poste escuro de 18 m com caveiras de lobo empilhadas e dois braços (cacho claro de ~2,2 m de largura);
 * - fogo: tripé de varas de 16 m com um cesto de brasa no topo e uma pluma de fumaça que sobe por cima da copa.
 * Como os outros sinais: tons por vértice, sem luz (o claro tem de sair papel mesmo na sombra da mata).
 */

const WOOD = 0.3;
const PALE = 0.9;
const BONE = 0.95;
const ASH = 0.22;
/** Meia altura da brasa e o quanto a pluma sobe (a de `findSigns` sobe 30 m a partir da chaminé; aqui 22 m do cesto). */
const FIRE_HEIGHT = 15.4;
const PLUME_SCALE = 0.75;
/** Rumo do vento no plano (rad), o mesmo de `findSigns`. */
const WIND_YAW = 0.6;
const SMOKE_RATE = 0.06;
const ENDS = 12; // sem tampas nas barras (faces 4 e 8 do `Builder`)

type V3 = readonly [number, number, number];

export type BeaconInfo = { x: number; z: number; kind: BeaconKind; /** topo da malha fixa (m acima do chão) */ top: number };

/** Número reproduzível em [0, 1) a partir de dois números. */
function jit(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Árvore morta descascada: tronco afilado e claro, ponta fina e galhos secos que sobem. */
function dead(b: Builder, x: number, z: number): number {
  const y = groundAt(x, z);
  b.cyl(0.62, 0.34, 11, 8, x, y - 0.3, z, PALE, { skip: 1 });
  b.cyl(0.34, 0.08, 9.3, 7, x, y + 10.6, z, PALE);
  // raízes expostas
  for (let k = 0; k < 4; k++) {
    const a = k * 1.6 + jit(x, z);
    b.bar([x, y + 0.9, z], [x + Math.cos(a) * 1.6, y - 0.1, z + Math.sin(a) * 1.6], 0.28, PALE, ENDS);
  }
  // galhos secos: sobem e se abrem, cada altura de um lado
  for (let k = 0; k < 6; k++) {
    const a = k * 2.4 + jit(z, x) * 3;
    const h = 8.2 + k * 2;
    const len = 3.6 - k * 0.45;
    const s = [x, y + h, z] as const;
    const e = [x + Math.cos(a) * len, y + h + len * 0.55, z + Math.sin(a) * len] as const;
    b.bar(s, e, 0.2 - k * 0.018, PALE, ENDS);
    b.bar(e, [e[0] + Math.cos(a + 0.7) * 1.1, e[1] + 0.9, e[2] + Math.sin(a + 0.7) * 1.1], 0.1, PALE, ENDS);
  }
  return y + 19.9;
}

/** Totem: poste escuro com caveiras de lobo e dois braços cruzados. */
function totem(b: Builder, x: number, z: number): number {
  const y = groundAt(x, z);
  b.cyl(0.3, 0.2, 18, 8, x, y - 0.3, z, WOOD);
  const skull = (cy: number, size: number, rot: number): void => {
    // crânio (prisma) e focinho (barra)
    b.prism(size, size * 0.9, size * 0.7, size * 0.7, size * 0.8, x, y + cy, z, BONE, { ry: rot });
    const fx = Math.sin(rot) * size * 0.9;
    const fz = Math.cos(rot) * size * 0.9;
    b.bar([x + fx * 0.3, y + cy + size * 0.3, z + fz * 0.3], [x + fx, y + cy + size * 0.25, z + fz], size * 0.38, BONE, ENDS);
  };
  for (let k = 0; k < 6; k++) skull(10.5 + k * 1.15, 0.85 - k * 0.04, k * 1.1 + jit(x, k));
  skull(17.2, 1.3, 0.4); // a maior, no alto
  // dois braços: varas cruzadas com uma caveira em cada ponta
  for (const [h, len, rot] of [[15, 1.5, 0.3], [12.4, 1.2, -0.5]] as const) {
    const dx = Math.cos(rot) * len;
    const dz = Math.sin(rot) * len;
    b.bar([x - dx, y + h, z - dz], [x + dx, y + h + 0.15, z + dz], 0.16, WOOD, ENDS);
    for (const sgn of [-1, 1]) skull(h - 0.35, 0.55, rot + sgn);
  }
  return y + 18.3;
}

/** Tripé de varas com cesto de brasa no alto. Devolve o topo e o ponto do fogo. */
function fire(b: Builder, x: number, z: number): { top: number; at: V3 } {
  const y = groundAt(x, z);
  const a0 = jit(x, z) * Math.PI;
  for (let k = 0; k < 3; k++) {
    const a = a0 + (k * 2 * Math.PI) / 3;
    b.bar([x + Math.cos(a) * 2.6, y - 0.3, z + Math.sin(a) * 2.6], [x + Math.cos(a) * 0.35, y + 16, z + Math.sin(a) * 0.35], 0.3, WOOD, ENDS);
  }
  // o cesto: aro de varas e lenha empilhada; o fogo mesmo é acento (`update`)
  b.cyl(1.2, 0.9, 0.7, 8, x, y + 14.7, z, WOOD);
  for (let k = 0; k < 5; k++) {
    const a = k * 1.3 + a0;
    b.bar([x + Math.cos(a) * 0.9, y + 15.4, z + Math.sin(a) * 0.9], [x - Math.cos(a) * 0.9, y + 15.7, z - Math.sin(a) * 0.9], 0.2, ASH, ENDS);
  }
  // pedras do fogo no chão, em círculo
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05;
    const px = x + Math.cos(a) * 3.4;
    const pz = z + Math.sin(a) * 3.4;
    b.prism(0.7, 0.6, 0.5, 0.45, 0.45, px, groundAt(px, pz) - 0.05, pz, 0.5);
  }
  return { top: y + 16, at: [x, y + FIRE_HEIGHT + 0.6, z] };
}

/** Os faróis de mata: malha fixa, brasa e fumaça. Ligue o `group` à cena e chame `update` a cada quadro. */
export class Beacons {
  readonly group = new THREE.Group();
  /** o que se mexe (nunca projeta sombra) */
  readonly animated: THREE.Mesh[] = [];
  readonly info: BeaconInfo[] = [];
  /** onde cada fogo acende (base da brasa e da pluma) */
  private fires: V3[] = [];
  private embers: THREE.InstancedMesh | null = null;
  private smoke: THREE.InstancedMesh | null = null;
  private smokeMat = new THREE.MeshBasicMaterial({ fog: false });
  private dummy = new THREE.Object3D();

  constructor(marks: readonly { x: number; z: number; beacon?: BeaconKind }[]) {
    this.group.name = "beacons";
    const solid = new Builder();
    for (const m of marks) {
      if (!m.beacon) continue;
      let top: number;
      if (m.beacon === "arvore") top = dead(solid, m.x, m.z);
      else if (m.beacon === "totem") top = totem(solid, m.x, m.z);
      else {
        const f = fire(solid, m.x, m.z);
        top = f.top;
        this.fires.push(f.at);
      }
      this.info.push({ x: m.x, z: m.z, kind: m.beacon, top: top - groundAt(m.x, m.z) });
    }
    if (solid.triCount > 0) {
      const mesh = new THREE.Mesh(solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.name = "beacons:solid";
      mesh.castShadow = false;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
    if (this.fires.length > 0) {
      const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), this.smokeMat, this.fires.length * PUFFS);
      smoke.frustumCulled = false;
      smoke.name = "beacons:smoke";
      this.smoke = smoke;
      this.group.add(smoke);
      this.animated.push(smoke);
      // brasa: losangos em acento (o mesmo vocabulário das lanternas dos mastros)
      const embers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }), this.fires.length * 2);
      embers.layers.set(NO_OUTLINE_LAYER);
      embers.frustumCulled = false;
      embers.name = "beacons:embers";
      this.embers = embers;
      this.group.add(embers);
      this.animated.push(embers);
    }
    this.update(0, 1);
  }

  /** `t` em segundos, `day` de 0 (noite) a 1 (dia): a fumaça é tinta de dia e clareia de noite, como a dos outros sinais. */
  update(t: number, day: number): void {
    this.smokeMat.color.setScalar(SMOKE_NIGHT + (SMOKE_DAY - SMOKE_NIGHT) * day);
    const d = this.dummy;
    const wx = Math.cos(WIND_YAW);
    const wz = Math.sin(WIND_YAW);
    if (this.smoke) {
      let n = 0;
      for (let s = 0; s < this.fires.length; s++) {
        const [bx, by, bz] = this.fires[s];
        for (let k = 0; k < PUFFS; k++) {
          const u = (t * SMOKE_RATE + k / PUFFS + s * 0.37) % 1;
          const r = plumeRadius(u) * 0.9;
          const drift = plumeDrift(u) * PLUME_SCALE;
          const sway = Math.sin(t * 0.8 + k * 1.9 + s) * 0.7 * u;
          d.position.set(bx + wx * drift - wz * sway, by + plumeRise(u) * PLUME_SCALE, bz + wz * drift + wx * sway);
          d.rotation.set(k * 2.3 + s, k * 1.3 + t * 0.1, k * 0.9);
          d.scale.set(r, r * 0.8, r);
          d.updateMatrix();
          this.smoke.setMatrixAt(n++, d.matrix);
        }
      }
      this.smoke.instanceMatrix.needsUpdate = true;
    }
    if (this.embers) {
      let n = 0;
      const night = 1 - day;
      for (let s = 0; s < this.fires.length; s++) {
        const [x, y, z] = this.fires[s];
        for (let k = 0; k < 2; k++) {
          // de noite a brasa cresce (como a lanterna); de dia fica do tamanho que é
          const flick = 1 + 0.18 * Math.sin(t * 7 + s * 2 + k * 3);
          d.position.set(x, y + 0.2 + k * 0.45, z);
          d.rotation.set(0, t * 0.8 + k, 0);
          d.scale.setScalar((0.55 - k * 0.15) * flick * (1 + night * 1.2));
          d.updateMatrix();
          this.embers.setMatrixAt(n++, d.matrix);
        }
      }
      this.embers.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Topo mínimo (m) que cada farol tem de ter na malha fixa: o de `BEACON` menos a pluma, que o fogo põe por cima. */
export const BEACON_MESH_MIN: Readonly<Record<BeaconKind, number>> = { arvore: BEACON.arvore.top - 0.5, totem: BEACON.totem.top - 0.5, fogo: 15 };
