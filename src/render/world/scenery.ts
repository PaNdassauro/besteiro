import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, type Scenery } from "../../lib/world/scenery";
import { CUT_GEO_MATERIAL } from "../obra";
import { Builder } from "../structures";

/**
 * Cenário alto de campo aberto: moinho quebrado, forca de gibão e cruzeiro de pedra (dois de cada, `lib/world/scenery.ts`
 * tem onde, nome e o miúdo do pé). Tudo em tinta contra o papel do campo, e cada peça tem UM elemento que a nomeia: as
 * quatro pás em X (moinho), a gaiola maciça pendurada do braço (forca), a cruz latina com braços a 2/3 (cruzeiro). As personas, sem saber o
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
 * Forca de gibão, um Γ limpo pra ler a 32–45 m (uma coluna do filtro ≈ 0,016·d m: 0,5 a 0,7 m; uma linha ≈ 1 a 1,4 m):
 * UM poste grosso de 8 m (1,2 m: a 32 m um poste de 0,8 era duas colunas ocas), UM braço de 1 m saindo do topo pra um lado só
 * (4 m além do poste), uma mão-francesa grossa e, na ponta, um CORPO pendurado (a gaiola de gibão tem o feitio dele): corda,
 * cabeça, tronco largo e pés, ~1,2 × 3,3 m, com ~3 m de céu entre ele e o poste. Era um bloco de 1 × 1,6 m, que a Marina
 * leu como "uma caixinha". Sem grade, sem barra fina, sem segunda perna: as versões de grade liam "portão" e "emaranhado
 * de paus". O braço corre no eixo x local, então com `yaw` ele fica de perfil pra quem chega.
 */
export const GALLOWS = { post: 1.2, height: 8, arm: 1, reach: 4.4, brace: 0.7, rope: 0.3, cageW: 1.2, cageH: 3.15, cageX: 4 } as const;

function gallows(b: Builder, f: Frame): void {
  const G = GALLOWS;
  const armY = G.height - G.arm / 2; // o topo do braço é o topo do poste
  const base = at(f, 0, -0.1, 0);
  b.box(2.6, 0.45, 2.6, base[0], base[1], base[2], STONE, { ry: f.yaw }); // base baixa
  b.bar(at(f, 0, -0.1, 0), at(f, 0, G.height, 0), G.post, DARK); // o poste
  b.bar(at(f, -G.post / 2, armY, 0), at(f, G.reach, armY, 0), G.arm, DARK); // o braço, de um lado só
  b.bar(at(f, G.post / 2, armY - 2.3, 0), at(f, 2.3, armY - G.arm / 2, 0), G.brace, DARK); // a mão-francesa
  // a corda (0,8 m, visível) e o corpo: cabeça, tronco que alarga nos ombros e os pés, tudo cheio
  const ropeTop = armY - G.arm / 2;
  const ropeBot = ropeTop - 0.8;
  b.bar(at(f, G.cageX, ropeTop, 0), at(f, G.cageX, ropeBot, 0), G.rope, DARK);
  const W = G.cageW;
  const head = at(f, G.cageX, ropeBot - 0.75, 0);
  b.box(W * 0.62, 0.75, W * 0.62, head[0], head[1], head[2], DARK, { ry: f.yaw });
  const torso = at(f, G.cageX, ropeBot - 0.75 - 1.4, 0);
  b.prism(W * 0.8, W * 0.7, W, W * 0.7, 1.4, torso[0], torso[1], torso[2], DARK, { ry: f.yaw });
  const feet = at(f, G.cageX, ropeBot - 0.75 - 1.4 - 1.0, 0);
  b.prism(W * 0.5, W * 0.5, W * 0.8, W * 0.7, 1.0, feet[0], feet[1], feet[2], DARK, { ry: f.yaw });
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
