import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, type Scenery } from "../../lib/world/scenery";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * Cenário alto de campo aberto: moinho quebrado, forca de gibão e cruzeiro de pedra (dois de cada, `lib/world/scenery.ts`
 * tem onde, nome e o miúdo do pé). Tudo em tinta contra o papel do campo, e cada peça tem UM elemento que a nomeia: as
 * quatro pás em X (moinho), a gaiola pendurada (forca), a cruz latina com braços a 2/3 (cruzeiro). As personas, sem saber o
 * que eram, leram "torre preta", "portão" e "poste em T" das primeiras versões. Malha fixa sem luz, tons por vértice, sem
 * fumaça nem brasa: nada aqui se mexe.
 * Ligação: `new SceneryMeshes()` e `scene.add(scenery.group)`; não precisa de `update`.
 */

// Tudo em tinta: as peças ficam em campo aberto, contra chão e céu de papel. Em faixas claras e escuras (como
// nasceram) a silhueta se partia em pedaços de uma célula a 40 m e a pedra clara sumia no papel: sobrava o contorno.
const DARK = 0.05;
const STONE = 0.08;
const ENDS = 12; // sem tampas nas barras (faces 4 e 8 do `Builder`)

/** Ponto local (lx à direita da peça, lz pra frente) no mundo, pelo rumo `yaw` da peça. */
type Frame = { x: number; z: number; y: number; yaw: number };
const at = (f: Frame, lx: number, ly: number, lz: number): [number, number, number] => [
  f.x + lx * Math.cos(f.yaw) + lz * Math.sin(f.yaw),
  f.y + ly,
  f.z - lx * Math.sin(f.yaw) + lz * Math.cos(f.yaw),
];

/**
 * Moinho quebrado, na escala de um moinho de verdade (~13 m): torre esguia de pedra (base de ~4 m) com telhado em cone e
 * QUATRO pás em X, cada uma um painel cheio de 1,8 × 6,5 m (a treliça fechada: o painel inteiro é tinta), uma delas
 * quebrada pela metade. É o X que diz "moinho": a persona que viu a torre sozinha leu "torre preta" e "caixa". As pás ficam
 * num plano (de frente, o X inteiro tem ~11,6 m; de lado, só a torre, 4 m): o alcance declarado vem do X a ~45°.
 */
function windmill(b: Builder, f: Frame): void {
  const HUB = 7;
  const FRONT = 1.9; // as pás ficam a 1,9 m do eixo da torre, pra frente
  b.cyl(2.05, 1.35, 8.4, 12, ...at(f, 0, -0.4, 0), STONE);
  // telhado em cone com beiral
  b.cyl(1.95, 0, 2.4, 12, ...at(f, 0, 7.95, 0), DARK);
  // eixo que sai da frente e o cubo
  const hub = at(f, 0, HUB, FRONT);
  b.bar(at(f, 0, HUB, 0.9), hub, 0.55, DARK, ENDS);
  b.box(0.9, 0.9, 0.5, ...at(f, 0, HUB - 0.45, FRONT), DARK, { ry: f.yaw });
  // pá: painel de `len` m a partir do cubo, `wid` de largura, no ângulo `th` da vertical; `broken` corta a ponta em dente
  const sail = (th: number, len: number, broken: boolean, lz: number): void => {
    const dx = Math.sin(th);
    const dy = Math.cos(th);
    const px = Math.cos(th);
    const py = -Math.sin(th);
    const pt = (r: number, w: number): [number, number, number] => at(f, dx * r + px * w, HUB + dy * r + py * w, lz);
    const W = 0.9;
    const R0 = 0.7;
    const R1 = broken ? 2.9 : len;
    b.quad2(pt(R0, -W), pt(R0, W), pt(R1, W), pt(R1, -W), DARK);
    b.bar(pt(R0, 0), pt(R1, 0), 0.28, DARK, ENDS); // o varal do meio, por cima
    if (broken) {
      // a ponta rasgada: um dente comprido de um lado, uma ripa solta
      b.quad2(pt(R1, -W), pt(R1, 0.1), pt(R1 + 1.1, -0.35), pt(R1 + 0.3, -W), DARK);
      b.bar(pt(R1 + 0.2, W * 0.8), pt(R1 + 1.5, W * 0.4), 0.14, DARK, ENDS);
    }
  };
  const q = Math.PI / 4;
  sail(q, 7.3, false, FRONT + 0.1); // cima, à direita: inteira (é ela que fecha o topo)
  sail(3 * q, 7.3, false, FRONT + 0.1); // baixo, à direita
  sail(5 * q, 7.3, false, FRONT + 0.1); // baixo, à esquerda
  sail(7 * q, 7.3, true, FRONT + 0.1); // cima, à esquerda: quebrada pela metade
  // escombros no pé (a toca mora ali, a uns 4 m)
  for (let k = 0; k < 6; k++) {
    const a = k * 1.1 + 0.4;
    const p = at(f, Math.cos(a) * 2.9, -0.2, Math.sin(a) * 2.9);
    b.box(0.6, 0.55, 0.5, p[0], groundAt(p[0], p[2]) - 0.1, p[2], k % 2 ? STONE : DARK, { ry: a });
  }
}

/**
 * Forca de gibão: UM poste alto (7 m), braço de 3 m com escora em diagonal e, pendurada do braço por uma corrente,
 * uma gaiola de ferro (1 × 1,8 m, barras verticais com vãos de papel) torta. É a gaiola que diz "forca": dois postes e
 * uma trave liam como "portão".
 */
function gallows(b: Builder, f: Frame): void {
  const POST = -1.2;
  const step = (w: number, d: number, y: number, tone: number): void => {
    const p = at(f, POST + 1, y, 0);
    b.box(w, 0.4, d, p[0], p[1] - 0.2, p[2], tone, { ry: f.yaw });
  };
  step(2.6, 1.5, 0.4, STONE);
  b.bar(at(f, POST, 0.2, 0), at(f, POST, 7.1, 0), 0.55, DARK, ENDS); // o poste
  b.bar(at(f, POST - 0.25, 6.6, 0), at(f, POST + 3.05, 6.6, 0), 0.4, DARK, ENDS); // o braço de 3 m
  b.bar(at(f, POST, 4.7, 0), at(f, POST + 1.7, 6.35, 0), 0.3, DARK, ENDS); // a escora em diagonal
  // a gaiola, pendurada a 3 m do poste e torta: tudo gira em torno do ponto da corrente
  const hx = POST + 2.7;
  const hy = 6.4;
  const tilt = 0.28;
  const cage = (cx: number, cy: number): [number, number, number] => {
    // (cx, cy) no quadro da gaiola, com o gancho em (0, 0): gira `tilt` e põe no mundo
    const x = cx * Math.cos(tilt) - cy * Math.sin(tilt);
    const y = cx * Math.sin(tilt) + cy * Math.cos(tilt);
    return at(f, hx + x, hy + y, 0);
  };
  b.bar(cage(0, 0), cage(0, -0.55), 0.09, DARK, ENDS); // corrente
  const top = -0.55;
  const bot = -2.35;
  b.bar(cage(-0.5, top), cage(0.5, top), 0.12, DARK, ENDS); // aro de cima
  b.bar(cage(-0.5, bot), cage(0.5, bot), 0.12, DARK, ENDS); // aro de baixo
  b.bar(cage(-0.5, top), cage(0, top + 0.35), 0.1, DARK, ENDS); // a cúpula
  b.bar(cage(0.5, top), cage(0, top + 0.35), 0.1, DARK, ENDS);
  for (const x of [-0.5, -0.17, 0.17, 0.5]) b.bar(cage(x, top), cage(x, bot), 0.1, DARK, ENDS); // barras verticais, vãos de papel
}

/**
 * Cruzeiro de pedra: cruz latina de verdade. Três degraus largos (3,5 m), fuste de 0,7 m e braços de 3 m × 0,6 m a 2/3
 * da altura do fuste (o poste com tampa lia "poste em T"): os braços ficam bem acima do meio, com o fuste seguindo
 * acima deles.
 */
function cross(b: Builder, f: Frame): void {
  const step = (w: number, y: number, tone: number): void => {
    const p = at(f, 0, y, 0);
    b.box(w, 0.35, w, p[0], p[1], p[2], tone, { ry: f.yaw });
  };
  step(3.5, -0.2, STONE);
  step(2.8, 0.15, DARK);
  step(2.1, 0.5, STONE);
  const base = 0.85;
  const top = 6.5;
  const shaft = at(f, 0, base, 0);
  b.prism(0.8, 0.8, 0.62, 0.62, top - 0.4 - base, shaft[0], shaft[1], shaft[2], DARK, { ry: f.yaw });
  const cap = at(f, 0, top - 0.4, 0);
  b.prism(0.62, 0.62, 0.1, 0.1, 0.4, cap[0], cap[1], cap[2], STONE, { ry: f.yaw });
  // os braços: 3 m de ponta a ponta, 0,6 m de espessura, a 2/3 do fuste; as pontas alargam um pouco
  const armY = base + ((top - base) * 2) / 3 - 0.3;
  const arms = at(f, 0, armY, 0);
  b.box(3, 0.6, 0.72, arms[0], arms[1], arms[2], STONE, { ry: f.yaw });
  for (const sgn of [-1, 1]) {
    const e = at(f, sgn * 1.32, armY - 0.15, 0);
    b.box(0.36, 0.9, 0.8, e[0], e[1], e[2], DARK, { ry: f.yaw });
  }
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
      // peça alta em campo aberto projeta sombra: sem ela o moinho e a forca boiavam no chão de papel
      mesh.castShadow = true;
      mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.group.add(mesh);
    }
  }
}
