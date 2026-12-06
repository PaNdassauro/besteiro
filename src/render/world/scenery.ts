import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, type Scenery } from "../../lib/world/scenery";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * Cenário alto de campo aberto: moinho quebrado, forca vazia e cruzeiro de pedra (dois de cada, `lib/world/scenery.ts`
 * tem onde, nome e o miúdo do pé). Silhueta alta e fina, com faixas alternadas de tom claro e escuro: de longe uma das
 * duas contrasta com qualquer fundo, o céu de tinta e o papel do chão (a mesma ideia do poste listrado dos sinais de
 * achado). Malha fixa sem luz, tons por vértice, sem fumaça nem brasa: nada aqui se mexe.
 * Ligação: `new SceneryMeshes()` e `scene.add(scenery.group)`; não precisa de `update`.
 */

// Tudo em tinta: as peças ficam em campo aberto, contra chão e céu de papel. Em faixas claras e escuras (como
// nasceram) a silhueta se partia em pedaços de uma célula a 40 m e a pedra clara sumia no papel: sobrava o contorno.
const DARK = 0.05;
const LIGHT = 0.05;
const STONE = 0.08;
const ENDS = 12; // sem tampas nas barras (faces 4 e 8 do `Builder`)

/** Ponto local (lx à direita da peça, lz pra frente) no mundo, pelo rumo `yaw` da peça. */
type Frame = { x: number; z: number; y: number; yaw: number };
const at = (f: Frame, lx: number, ly: number, lz: number): [number, number, number] => [
  f.x + lx * Math.cos(f.yaw) + lz * Math.sin(f.yaw),
  f.y + ly,
  f.z - lx * Math.sin(f.yaw) + lz * Math.cos(f.yaw),
];

/** Faixas empilhadas de um tronco de cone: tons alternados de baixo pra cima. */
function banded(b: Builder, f: Frame, rb: number, rt: number, y0: number, h: number, bands: number, seg: number, a: number, c: number): void {
  const bh = h / bands;
  for (let k = 0; k < bands; k++) {
    const r0 = rb + ((rt - rb) * k) / bands;
    const r1 = rb + ((rt - rb) * (k + 1)) / bands;
    const p = at(f, 0, y0 + k * bh, 0);
    b.cyl(r0, r1, bh + 0.02, seg, p[0], p[1], p[2], k % 2 === 0 ? a : c, { skip: k === 0 ? 0 : 1 });
  }
}

/**
 * Moinho quebrado, na escala de um moinho de verdade (~12 m): torre de pedra de 9 m em faixas, borda do topo comida, eixo
 * com uma pá inteira de ~7 m e uma quebrada pendurada. O alcance dele sai da largura do vão das pás (`SCENERY_KIND`).
 */
function windmill(b: Builder, f: Frame): void {
  const HUB = 7.4;
  banded(b, { ...f, y: f.y - 0.5 }, 2.8, 1.9, 0, 9, 5, 12, STONE, DARK);
  // a borda do topo, quebrada: dentes de alturas diferentes
  const rim = [0.8, 0.2, 1, 0.4, 0.85, 0.15, 0.95, 0.35];
  rim.forEach((h, k) => {
    const a = (k / rim.length) * Math.PI * 2;
    const p = at(f, Math.cos(a) * 1.55, 8.4, Math.sin(a) * 1.55);
    b.box(0.8, h + 0.7, 0.8, p[0], p[1], p[2], k % 2 ? STONE : DARK, { ry: f.yaw + a });
  });
  // eixo de madeira que sai da frente da torre e o cubo das pás
  const hub = at(f, 0, HUB, 2.6);
  b.bar(at(f, 0, HUB, 0.8), hub, 0.55, DARK, ENDS);
  // pá inteira: dois varais e travessas; a ponta passa dos 11,9 m
  const tip = at(f, 5.2, HUB + 4.5, 2.9);
  const tip2 = at(f, 6.4, HUB + 3.8, 2.9);
  b.bar(hub, tip, 0.34, DARK, ENDS);
  b.bar(hub, tip2, 0.26, LIGHT, ENDS);
  for (let k = 1; k <= 6; k++) {
    const t = k / 7;
    const p = [hub[0] + (tip[0] - hub[0]) * t, hub[1] + (tip[1] - hub[1]) * t, hub[2] + (tip[2] - hub[2]) * t] as const;
    const q = [hub[0] + (tip2[0] - hub[0]) * t, hub[1] + (tip2[1] - hub[1]) * t, hub[2] + (tip2[2] - hub[2]) * t] as const;
    b.bar([p[0], p[1], p[2]], [q[0], q[1], q[2]], 0.14, k % 2 ? LIGHT : DARK, ENDS);
  }
  // pá quebrada, pendurada pro lado, e o toco de uma terceira
  const broken = at(f, -3.4, HUB - 3.4, 2.9);
  b.bar(hub, broken, 0.4, DARK, ENDS);
  b.bar(broken, at(f, -3.8, HUB - 4.6, 2.9), 0.2, LIGHT, ENDS);
  b.bar(hub, at(f, 0.4, HUB - 3.2, 2.9), 0.38, DARK, ENDS);
  // escombros no pé (a toca mora ali, a uns 4 m)
  for (let k = 0; k < 6; k++) {
    const a = k * 1.1 + 0.4;
    const p = at(f, Math.cos(a) * 3, -0.2, Math.sin(a) * 3);
    b.box(0.6, 0.55, 0.5, p[0], groundAt(p[0], p[2]) - 0.1, p[2], k % 2 ? STONE : DARK, { ry: a });
  }
}

/** Forca vazia: plataforma de degraus, um poste listrado, a trave de 3 m, o escora e a corda solta. */
function gallows(b: Builder, f: Frame): void {
  const step = (w: number, d: number, y: number, lz: number, tone: number): void => {
    const p = at(f, 0, y, lz);
    b.box(w, 0.4, d, p[0], p[1] - 0.2, p[2], tone, { ry: f.yaw });
  };
  step(3, 1.5, 0.4, 0, STONE);
  step(2.1, 0.9, 0.8, 0.1, DARK);
  // poste: quatro faixas, e a trave por cima dele até os 6,2 m
  for (let k = 0; k < 4; k++) {
    const a = at(f, -1.2, 0.6 + k * 1.4, 0);
    const c = at(f, -1.2, 0.6 + (k + 1) * 1.4 + 0.02, 0);
    b.bar(a, c, 0.5, k % 2 === 0 ? DARK : LIGHT, ENDS);
  }
  b.bar(at(f, -1.5, 6, 0), at(f, 1.5, 6, 0), 0.42, DARK, ENDS);
  b.bar(at(f, -1.2, 4.3, 0), at(f, -0.1, 5.8, 0), 0.26, LIGHT, ENDS);
  // corda solta com o nó
  b.bar(at(f, 0.9, 5.8, 0), at(f, 0.9, 3.9, 0), 0.1, LIGHT, ENDS);
  const knot = at(f, 0.9, 3.7, 0);
  b.box(0.3, 0.45, 0.3, knot[0], knot[1], knot[2], DARK, { ry: f.yaw });
}

/** Cruzeiro de pedra: três degraus, fuste em faixas que afina, braços de 2,4 m e o remate no alto. */
function cross(b: Builder, f: Frame): void {
  const step = (w: number, h: number, y: number, tone: number): void => {
    const p = at(f, 0, y, 0);
    b.box(w, h, w, p[0], p[1], p[2], tone, { ry: f.yaw });
  };
  step(2.4, 0.4, -0.2, STONE);
  step(1.8, 0.4, 0.2, DARK);
  step(1.3, 0.4, 0.6, STONE);
  for (let k = 0; k < 4; k++) {
    const w = 0.8 - k * 0.07;
    const p = at(f, 0, 1 + k * 1.2, 0);
    b.box(w, 1.22, w, p[0], p[1], p[2], k % 2 === 0 ? LIGHT : DARK, { ry: f.yaw });
  }
  const arms = at(f, 0, 4.2, 0);
  b.box(2.4, 0.55, 0.55, arms[0], arms[1], arms[2], LIGHT, { ry: f.yaw });
  for (const sgn of [-1, 1]) {
    const e = at(f, sgn * 1.0, 4.2, 0);
    b.box(0.3, 0.8, 0.8, e[0], e[1] - 0.12, e[2], DARK, { ry: f.yaw });
  }
  const top = at(f, 0, 5.8, 0);
  b.prism(0.62, 0.62, 0.05, 0.05, 0.9, top[0], top[1], top[2], LIGHT, { ry: f.yaw });
  const cap = at(f, 0, 5.7, 0);
  b.box(0.7, 0.2, 0.7, cap[0], cap[1], cap[2], DARK, { ry: f.yaw });
}

export type SceneryInfo = { name: string; x: number; z: number; kind: Scenery["kind"]; /** topo da malha (m acima do chão do pé) */ top: number };

/** O cenário alto: malha fixa. */
export class SceneryMeshes {
  readonly group = new THREE.Group();
  readonly info: SceneryInfo[] = [];

  constructor(list: readonly Scenery[] = SCENERY) {
    this.group.name = "scenery";
    const solid = new Builder();
    for (const s of list) {
      const f: Frame = { x: s.x, z: s.z, y: groundAt(s.x, s.z), yaw: s.yaw };
      if (s.kind === "moinho") windmill(solid, f);
      else if (s.kind === "forca") gallows(solid, f);
      else cross(solid, f);
      this.info.push({ name: s.name, x: s.x, z: s.z, kind: s.kind, top: SCENERY_KIND[s.kind].top });
    }
    if (solid.triCount > 0) {
      const mesh = new THREE.Mesh(solid.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      mesh.name = "scenery:solid";
      mesh.castShadow = false;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
  }
}
