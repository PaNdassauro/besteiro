import * as THREE from "three";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, type Scenery } from "../../lib/world/scenery";
import { CUT_GEO_MATERIAL } from "../obra";
import { BOT, Builder, TOP } from "../structures";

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

/** O moinho (rodada 16): as quatro pás de painel cheio (comprimento e largura em m, o giro de cada uma em torno do próprio eixo, em rad). */
export const WINDMILL = { sail: 8.4, sailWidth: 2, twist: 0.6, hub: 8, base: 2.1, top: 0.8, height: 9.6 } as const;

/**
 * Moinho de vento, na escala de um de verdade (~14,6 m): torre tronco-cônica de pedra (4,2 m na base, afinando pra 1,6 m no topo: os braços de baixo saem logo da torre) com
 * telhado em cone e QUATRO pás em X, cada uma uma chapa CHEIA de 8,4 × 2 m (nada de treliça: a treliça fina some a 60 m, onde 1 m são
 * ~8,5 px), com céu nos quatro vãos entre elas. As pás levam um giro de 35° em torno do próprio eixo, como as de verdade: de lado, o X
 * deixa de ser uma linha e vira quatro tiras inclinadas. A persona que viu a torre sozinha leu "torre preta" e depois "torre com bico":
 * é o X que diz "moinho". O plano das pás é a frente da peça (`yaw`): a clareira e o teste miram a estrada daquele lado.
 */
function windmill(b: Builder, f: Frame): void {
  const W = WINDMILL;
  const FRONT = 1.8; // as pás ficam a 2,3 m do eixo da torre, pra frente
  b.cyl(W.base, W.top, W.height, 12, ...at(f, 0, -0.5, 0), STONE);
  // telhado em cone com beiral
  b.cyl(1.3, 0, 2.2, 12, ...at(f, 0, W.height - 0.65, 0), DARK);
  // eixo que sai da frente e o cubo
  const hub = at(f, 0, W.hub, FRONT);
  b.bar(at(f, 0, W.hub, 0.9), hub, 0.6, DARK, ENDS);
  b.box(1.0, 1.0, 0.6, ...at(f, 0, W.hub - 0.5, FRONT), DARK, { ry: f.yaw });
  // pá: chapa de `W.sail` m a partir do cubo, `W.sailWidth` de largura, no ângulo `th` da vertical, girada `W.twist` em torno do eixo dela
  const sail = (th: number): void => {
    const dx = Math.sin(th);
    const dy = Math.cos(th);
    const px = Math.cos(th);
    const py = -Math.sin(th);
    const hw = W.sailWidth / 2;
    const pt = (r: number, w: number): [number, number, number] => at(f, dx * r + px * w * Math.cos(W.twist), W.hub + dy * r + py * w * Math.cos(W.twist), FRONT + 0.1 + w * Math.sin(W.twist));
    const R0 = 1.4;
    b.quad2(pt(R0, -hw), pt(R0, hw), pt(W.sail, hw), pt(W.sail, -hw), DARK);
    b.bar(pt(R0, 0), pt(W.sail, 0), 0.3, DARK, ENDS); // o varal do meio, por cima
  };
  for (const th of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) sail(th);
  // escombros no pé (a toca mora ali, a uns 4 m)
  for (let k = 0; k < 6; k++) {
    const a = k * 1.1 + 0.4;
    const p = at(f, Math.cos(a) * 3.4, -0.2, Math.sin(a) * 3.4);
    b.box(0.6, 0.55, 0.5, p[0], groundAt(p[0], p[2]) - 0.1, p[2], k % 2 ? STONE : DARK, { ry: a });
  }
}

/**
 * Forca de gibão, um Γ limpo pra ler a 32–45 m (uma coluna do filtro ≈ 0,016·d m: 0,5 a 0,7 m; uma linha ≈ 1 a 1,4 m):
 * UM poste grosso de 8 m (1,2 m: a 32 m um poste de 0,8 era duas colunas ocas), UM braço de 1 m saindo do topo pra um lado só
 * (4 m além do poste), uma ESCORA em diagonal grossa e, na ponta, um CORPO pendurado de uma corda visível de 1,3 m (rodada 16: era um
 * bloco de 1,2 × 3,2 m que a Marina leu como "batente de porta com algo dentro"): cabeça de 0,9 m, pescoço fino, ombros de 1,5 m,
 * tronco que afina, pernas juntas que afinam até os pés, ~1,5 × 4 m, com ~2,6 m de céu entre ele e o poste. O que tira a forca de
 * "porta" é o triângulo da escora (porta não tem) e o corpo ser mais largo nos ombros que nos pés. Sem grade, sem barra fina, sem
 * segunda perna. O braço corre no eixo x local, então com `yaw` ele fica de perfil pra quem chega.
 */
export const GALLOWS = { post: 1.2, height: 8, arm: 1, reach: 4.4, brace: 0.8, rope: 0.35, cageW: 1.5, cageH: 4.05, cageX: 4, feet: 1.65, shoulders: 4.2, head: 5.7 } as const;
/** O enforcado (rodada 17), maior que o natural pra se ler a 30 m (1 célula ≈ 0,4 × 0,67 m): cabeça, tronco, DOIS braços soltos e DUAS pernas, com céu entre todos. */
export const HANGED = { headW: 1.0, headH: 1.0, neck: 0.5, torsoW: 1.5, waistW: 1.0, torsoH: 1.4, limb: 0.55, armOut: 1.55, legOut: 0.7 } as const;

function gallows(b: Builder, f: Frame): void {
  const G = GALLOWS;
  const H = HANGED;
  const armY = G.height - G.arm / 2; // o topo do braço é o topo do poste
  const base = at(f, 0, -0.1, 0);
  b.box(2.6, 0.45, 2.6, base[0], base[1], base[2], STONE, { ry: f.yaw, skip: BOT }); // base baixa
  b.bar(at(f, 0, -0.1, 0), at(f, 0, G.height, 0), G.post, DARK); // o poste
  b.bar(at(f, -G.post / 2, armY, 0), at(f, G.reach, armY, 0), G.arm, DARK); // o braço, de um lado só
  b.bar(at(f, G.post / 2, armY - 2.8, 0), at(f, 2.8, armY - G.arm / 2, 0), G.brace, DARK); // a escora em diagonal
  const ropeTop = armY - G.arm / 2;
  const headTop = ropeTop - 1.3;
  b.bar(at(f, G.cageX, ropeTop, 0), at(f, G.cageX, headTop, 0), G.rope, DARK); // a corda
  const part = (wb: number, db: number, wt: number, dt: number, h: number, y: number, skip = 0): void => {
    const p = at(f, G.cageX, y, 0);
    b.prism(wb, db, wt, dt, h, p[0], p[1], p[2], DARK, { ry: f.yaw, skip });
  };
  const headBase = headTop - H.headH;
  part(H.headW * 0.8, H.headW * 0.8, H.headW, H.headW, H.headH, headBase); // a cabeça, mais larga em cima
  const neckBase = headBase - H.neck;
  part(0.35, 0.35, 0.35, 0.35, H.neck + 0.05, neckBase, BOT | TOP); // o pescoço fino: um vão de céu entre a cabeça e os ombros
  const torsoBase = neckBase - H.torsoH;
  part(H.waistW, 0.7, H.torsoW, 0.8, H.torsoH, torsoBase, TOP); // o tronco: ombros de 1,5 m, cintura de 1 m
  // os braços soltos, pendendo dos ombros e abrindo pra fora: vão de céu entre cada um e o tronco
  const shoulderY = torsoBase + H.torsoH - 0.3;
  const handY = shoulderY - 1.7;
  for (const sg of [-1, 1]) {
    b.bar(at(f, G.cageX + sg * (H.torsoW / 2), shoulderY, 0), at(f, G.cageX + sg * H.armOut, handY, 0), H.limb, DARK, ENDS);
    // as pernas, afastadas: pendem da cintura e abrem um pouco
    b.bar(at(f, G.cageX + sg * 0.3, torsoBase + 0.1, 0), at(f, G.cageX + sg * H.legOut, G.feet + 0.3, 0), H.limb + 0.1, DARK, ENDS);
  }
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
