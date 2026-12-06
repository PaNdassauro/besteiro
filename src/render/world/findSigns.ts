import * as THREE from "three";
import type { Find, FindKind } from "../../lib/world/finds";
import { groundAt } from "../../lib/world/field";
import { hash2 } from "../../lib/world/noise";
import { MINOR_PERMANENT, MINOR_SIGN, type MinorKind } from "../../lib/world/minor";
import type { Site } from "../../lib/world/sites";
import { CUT_GEO_MATERIAL, NO_OUTLINE_LAYER } from "../obra";
import { Builder } from "../structures";
import { farGlowMaterial, GLOW_COLOR } from "./siteMeshes";

/**
 * Um sinal de longe por achado: o que faz o olhar parar a 60–150 m neste filtro (de 1 bit, células de ~10×15 px).
 * De longe só sobrevivem forma alta e cheia contra o céu (tinta) e o acento, e este precisa de ≥ 1 célula:
 * por isso o acento aqui é pouco, pequeno e preso ao objeto (lanterna no mastro, sulco da pedra, brilho do baú).
 *
 * - eremita aceso → coluna de fumaça (a pista fala em fumaça/chaminé); o que partiu (pista de fogueira fria) → varapau com pano
 * - mirante → mastro de ~11 m com bandeira que balança e uma lanterna no topo
 * - carroça → arcos da lona de pé e um mastro torto com trapo · cova → cruz torta e monte de pedras
 * - ruína → coluna quebrada · bote → mastro com vela rasgada · esconderijo → só um trapo numa estaca · altar → menir com sulco
 *
 * Tudo se constrói uma vez: sólido fundido numa malha, bandeiras numa malha de vértices atualizados no lugar, fumaça numa
 * `InstancedMesh`, lanternas e brilhos de baú noutra. O `update` por quadro não aloca.
 */

/** Altura mínima (m) que o topo de cada tipo de sinal tem de alcançar; o teste trava. Cova e esconderijo são baixos de propósito. */
export const SIGN_MIN_TOP: Record<FindKind, number> = {
  eremita: 8, // o aceso passa de 16 m (fumaça, travado à parte); o que partiu tem o varapau de ~9 m
  mirante: 11,
  carroca: 8,
  ruina: 6,
  bote: 6.5,
  altar: 8,
  cova: 3.5,
  esconderijo: 3,
};

/** Tipos que têm de chamar o olhar de longe (o resto é pista de perto). */
export const SIGN_CALLS: readonly FindKind[] = ["eremita", "mirante", "carroca", "ruina", "bote", "altar"];

/** Esta pista promete fumaça? (A cabana do eremita que partiu, de fogueira fria, não solta.) */
export function promisesSmoke(f: Find): boolean {
  return f.kind === "eremita" && /fuma[çc]a|chamin[ée]/i.test(f.hint);
}

// ---- parâmetros ------------------------------------------------------------------------------

/** Rumo do vento no plano (rad, atan2(z, x)): a fumaça e as bandeiras vão pra lá. */
const WIND_YAW = 0.6;
export const PUFFS = 12;
const PUFF_TRIS = 20; // icosaedro sem subdivisão
const SMOKE_RISE = 30; // de ~3,9 m (boca da chaminé) a ~34 m: uns 20 m de pluma acima da copa (pinheiros de 8–11 m). Com 18 só a ponta aparecia
const SMOKE_R0 = 0.9;
const SMOKE_R1 = 3.4;
/**
 * Tufo sim, tufo não, o raio cai a esta fração: com todos iguais e encostados a pluma de longe era uma barra maciça
 * inclinada (a "fita preta no céu" do print 44, que dois críticos leram como defeito do filtro). Com gomos e
 * estrangulamentos a silhueta é de fumaça que sobe em baforadas.
 */
export const PUFF_THIN = 0.7;
/** Raio do tufo `k` na fração `u` da vida: o de `plumeRadius`, estrangulado nos ímpares. */
export function puffRadius(u: number, k: number): number {
  return plumeRadius(u) * (k % 2 === 1 ? PUFF_THIN : 1);
}
const SMOKE_DRIFT = 24;
const SMOKE_RATE = 0.06; // voltas por segundo: um tufo leva ~17 s pra subir
// a fumaça não recebe luz: com luz, cada tufo tem topo claro e barriga escura, e a coluna vira um poste listrado.
// de dia é tinta: acima da copa ela recorta contra o céu de papel (em meio-tom ninguém a achou). De noite clareia
// até o meio da curva larga, pra não sumir no céu de tinta
export const SMOKE_DAY = 0.03;
export const SMOKE_NIGHT = 0.3;
// a lona também não: debaixo da mata a luz não chega e o claro saía tinta. de noite escurece junto com o resto
const PALE_NIGHT = 0.22;
const GROOVE_DAY = new THREE.Color(0.02, 0.02, 0.02);
const GROOVE_NIGHT = new THREE.Color(GLOW_COLOR);

/** Altura de um tufo na fração `u` da vida (0 na boca da chaminé, 1 no fim): sobe depressa e vai parando. */
export function plumeRise(u: number): number {
  return SMOKE_RISE * (1 - (1 - u) * (1 - u));
}

/** Quanto o vento já levou o tufo: quase nada na saída, muito lá em cima (a pluma deita). */
export function plumeDrift(u: number): number {
  return SMOKE_DRIFT * Math.pow(u, 1.6);
}

/** Raio do tufo: fino na boca, gordo a ~60% do caminho, e desfia em tufos soltos no fim. */
export function plumeRadius(u: number): number {
  const body = SMOKE_R0 + (SMOKE_R1 - SMOKE_R0) * Math.sin(Math.PI * Math.pow(u, 1.3));
  return body * Math.min(1, u * 9) * Math.min(1, (1 - u) * 6);
}
const FLAG_SEG = 5;
const FLAG_RANGE = 280; // além disso (névoa) a bandeira nem se mexe
/** O brilho de "tem o que pegar aqui" aparece a esta distância (m). É papel, não acento, então pode chamar de mais longe. */
export const SPARK_RANGE = 30;
/** O brilho é um fuso em pé: meia altura e meia largura crescem com a distância (a 30 m, ~3 linhas por ~1,5 coluna). */
export const SPARK_TALL = { min: 0.7, k: 0.046 } as const;
const SPARK_R = 0.2;
/**
 * O brilho tem duas metades, a de cima papel e a de baixo tinta, que trocam de lugar a cada `SPARK_BLINK` s. Um
 * losango só de papel sumia no chão claro ao sol (sobrava o contorno); assim uma das metades sempre contrasta com o
 * fundo, e a troca é o piscar.
 */
export const SPARK_BLINK = 0.6;
/** Neste instante o brilho `id` está de ponta-cabeça (tinta em cima)? Cada um com sua fase. */
export function sparkFlipped(t: number, id: number): boolean {
  return Math.floor(t / SPARK_BLINK + id * 0.37) % 2 === 1;
}
/** O brilho nunca fica menor que ~1,4 célula de tela: raio mínimo por metro de distância. */
const SPARK_K = 0.022;
const LANTERN_R = 0.6;
const LANTERN_FAR = 110;
const BEAD_TRIS = 8; // octaedro
export const TRI_BUDGET = 300;
/** Grossura do poste da marca de batedor: a 12 m são 2 colunas. */
export const MARCA_POST = 0.4;
/** Lados de cada fiada do cesto da colmeia e trechos de cada costela da ossada: a 8 m um lado tem 2 a 3 células, mais que isso não se lê. */
export const HIVE_SIDES = 8;
export const RIB_SEGMENTS = 4;
/** Quanto cada barra da costela passa da junta (m): com 45° de dobra e 0,22 m de grossura, a cunha aberta pede ~0,05. */
export const RIB_JOINT = 0.06;
/** O crânio da ossada (x local do centro da cabeça) e a galhada: duas pás em leque de 1,3 × 1 m, uma de cada lado do crânio, com vão de céu entre elas. */
export const SKULL = { x: -1.35 } as const;
export const ANTLER = { reach: 1.1, y: 1.75, base: 0.6, w: 1.3, h: 1.0, z: 0.35 } as const;
/** Quanto a lanterna cresce de noite, no máximo (de dia fica do tamanho que é). */
const LANTERN_GROW = 3;

// tons de cinza por vértice (o filtro lê a luz sobre eles)
// madeira desbotada (cinza médio): contra a mata escura o que escurece some, e contra o céu o contorno já recorta
const WOOD = 0.42;
const WOOD_PALE = 0.55;
const STONE = 0.58;
const STONE_DK = 0.45;
const CLOTH = 0.25;
const CANVAS = 0.55;
const CANVAS_PALE = 0.9; // lona clara: contra a mata escura o que se lê é o claro

// iguais aos de structures.ts: faces que a peça não precisa desenhar
const BOT = 1;
const FRONT = 8;
const BACK = 4;
const ENDS = FRONT | BACK; // tampas de uma barra

type V3 = readonly [number, number, number];

export type SignInfo = {
  id: number;
  kind: FindKind;
  /** altura (m) do ponto mais alto do sinal acima do chão do achado */
  top: number;
  tris: number;
  smoke: boolean;
  flags: number;
};

type FlagSpec = { x: number; y: number; z: number; yaw: number; len: number; hgt: number; phase: number; tone: number; drops: number[] };

// ---- construção ------------------------------------------------------------------------------

/** Número reproduzível em [0, 1) a partir de dois inteiros. */
function jit(a: number, b: number): number {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

class Acc {
  readonly solid = new Builder();
  readonly accent = new Builder();
  /** pano claro que não recebe luz (lona): sai papel de dia mesmo na sombra da mata */
  readonly pale = new Builder();
  readonly flags: FlagSpec[] = [];
  readonly smoke: V3[] = [];
  readonly lanterns: V3[] = [];
  readonly sparks: V3[] = [];
  /** topo do que não é malha fixa (bandeira, fumaça, lanterna) no sinal em construção, em y absoluto */
  extraTop = -Infinity;
}

/** O quadro de um achado: u aponta pro baú, v pro lado (o mesmo de `findSites`). */
class Frame {
  readonly ux: number;
  readonly uz: number;
  readonly vx: number;
  readonly vz: number;
  /** giro que faz a frente (+z) de uma peça olhar pra u */
  readonly phi: number;
  constructor(readonly f: Find) {
    const dx = f.loot.x - f.x;
    const dz = f.loot.z - f.z;
    const len = Math.hypot(dx, dz) || 1;
    this.ux = dx / len;
    this.uz = dz / len;
    this.vx = this.uz;
    this.vz = -this.ux;
    this.phi = Math.atan2(this.ux, this.uz);
  }

  /** (a ao longo de u, c ao longo de v) → x, z do mundo */
  x(a: number, c: number): number {
    return this.f.x + this.ux * a + this.vx * c;
  }

  z(a: number, c: number): number {
    return this.f.z + this.uz * a + this.vz * c;
  }
}

type Spark = { id: number; set: 0 | 1 | 2; at: V3 };
const NONE: readonly number[] = [];

type Ctx = { acc: Acc; fr: Frame; sites: readonly Site[] };

const ground = (x: number, z: number): V3 => [x, groundAt(x, z), z];

/** Poste inclinado do chão até `h` de altura (a ponta anda `lx, lz` na horizontal). Devolve a ponta. */
function pole(acc: Acc, x: number, z: number, h: number, lx: number, lz: number, thick: number, tone: number): V3 {
  const [, y] = ground(x, z);
  const top: V3 = [x + lx, y + h, z + lz];
  acc.solid.bar([x, y - 0.3, z], top, thick, tone, ENDS);
  acc.extraTop = Math.max(acc.extraTop, top[1]);
  return top;
}

/**
 * Vara de romeiro: uma vara torta com duas fitas claras, ao lado de cada marco de beira de vale. A fita é o
 * vocabulário de "aqui tem o que ler": pano sem luz, que sai papel mesmo na sombra da parede do vale (o marco
 * em si, de pedra, some na tinta).
 */
export const RIBBON_POLE = 6.5;
export const RIBBON_W = 1.8; // a 60 m, quase 2 colunas: com 0,9 a fita era um risco que a mata comia
const RIBBON_DARK = 0.03; // a fita escura: tinta mesmo com sol
/** O losango do brilho: as quatro faces de cima em papel, as quatro de baixo em tinta. */
export function glintGeometry(): THREE.BufferGeometry {
  const base = new THREE.OctahedronGeometry(1);
  const g = base.index ? base.toNonIndexed() : base;
  const pos = g.getAttribute("position");
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) col.fill(pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2) > 0 ? 1 : RIBBON_DARK, i * 3, i * 3 + 9);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
/** Tufo de erva: meia largura (m) da lâmina escura no pé (a clara tem 60 % disso). */
export const ERVA = { wide: 0.75 } as const;
function ribbon(acc: Acc, x: number, z: number): void {
  const a = jit(x, z) * Math.PI * 2;
  const px = x + Math.cos(a) * 1.7;
  const pz = z + Math.sin(a) * 1.7;
  const top = pole(acc, px, pz, RIBBON_POLE, Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.2, WOOD_PALE);
  const wx = Math.cos(WIND_YAW);
  const wz = Math.sin(WIND_YAW);
  for (let k = 0; k < 2; k++) {
    const len = 3.6 - k * 1.1;
    const y = top[1] - 0.15 - k * 0.9;
    const w = RIBBON_W;
    const a0: V3 = [top[0], y, top[2]];
    const b0: V3 = [top[0] + wx * w, y - 0.1, top[2] + wz * w];
    // a ponta de baixo vai um pouco com o vento
    const a1: V3 = [top[0] + wx * 0.35, y - len, top[2] + wz * 0.35];
    const b1: V3 = [top[0] + wx * (w + 0.45), y - len + 0.15, top[2] + wz * (w + 0.45)];
    // uma clara e uma escura: contra o céu (papel) lê a escura, contra a encosta em sombra (tinta) lê a clara
    acc.pale.quad2(a0, b0, b1, a1, k === 0 ? CANVAS_PALE : RIBBON_DARK);
  }
}

/** Pedra bruta no chão, com giro e tamanho reproduzíveis. */
function rock(acc: Acc, x: number, z: number, size: number, tone: number, k: number): void {
  const [, y] = ground(x, z);
  const j = (n: number): number => jit(x * 3.1 + n, z * 1.7 + k);
  acc.solid.prism(size * (0.9 + j(1) * 0.4), size * (0.9 + j(2) * 0.4), size * 0.6, size * 0.55, size * (0.55 + j(3) * 0.4), x, y - 0.1, z, tone, {
    rx: (j(4) - 0.5) * 0.5,
    ry: j(5) * 3,
    rz: (j(6) - 0.5) * 0.5,
    skip: BOT,
  });
}

function flag(acc: Acc, at: V3, len: number, hgt: number, tone: number): void {
  const k = acc.flags.length;
  const drops: number[] = [];
  for (let i = 0; i <= FLAG_SEG; i++) drops.push(i === 0 ? 1 : 0.55 + 0.45 * jit(at[0] + i, at[2] + k)); // rasgado: a borda de baixo desce irregular
  // o pano estica de lado pra quem vem do centro do vale (de frente pra ele, não de ponta): perpendicular ao rumo do centro, a favor do vento
  const px = at[2];
  const pz = -at[0];
  const side = px * Math.cos(WIND_YAW) + pz * Math.sin(WIND_YAW) >= 0 ? 1 : -1;
  acc.flags.push({ x: at[0], y: at[1], z: at[2], yaw: Math.atan2(pz * side, px * side), len, hgt, phase: jit(at[0], at[2]) * 6.28, tone, drops });
  acc.extraTop = Math.max(acc.extraTop, at[1]);
}

function lantern(acc: Acc, at: V3): void {
  acc.lanterns.push(at);
  acc.extraTop = Math.max(acc.extraTop, at[1] + LANTERN_R);
}

/** Altura da estaca fincada em (px, pz) pra ponta ficar `top` acima do chão do miúdo em (x, z): em encosta o pé dela sobe ou desce. */
function stake(x: number, z: number, px: number, pz: number, top: number): number {
  return Math.max(1.5, top + groundAt(x, z) - groundAt(px, pz));
}

/** As duas malhas dos sinais de miúdo: madeira com luz e pano sem luz. Separadas das dos achados pra poderem sumir. */
type MinorAcc = { solid: Builder; pale: Builder };

/** Estaca do chão até `h` (a ponta anda `lx, lz`). Devolve a ponta. */
function post(b: Builder, x: number, z: number, h: number, lx: number, lz: number, thick: number, tone: number): V3 {
  const [, y] = ground(x, z);
  const top: V3 = [x + lx, y + h, z + lz];
  b.bar([x, y - 0.3, z], top, thick, tone, ENDS);
  return top;
}

/**
 * Pano em cruz (dois planos a 90°): tem largura de qualquer lado que se olhe, ao contrário da bandeira, que de ponta
 * some. Em três faixas, escura, clara e escura: pano claro some no chão claro e, na mata, é mais uma fresta de céu
 * entre as copas. O escuro lê no campo ao sol; na sombra quem o solta do fundo é o aro de papel (classe de recorte).
 */
function cloth(b: Builder, at: V3, wTop: number, wBot: number, h: number, tone: number): void {
  for (const [ax, az] of [[1, 0], [0, 1]] as const) {
    for (let k = 0; k < 3; k++) {
      const w0 = wTop + ((wBot - wTop) * k) / 3;
      const w1 = wTop + ((wBot - wTop) * (k + 1)) / 3;
      const y0 = at[1] - (h * k) / 3;
      const y1 = at[1] - (h * (k + 1)) / 3;
      b.quad2(
        [at[0] - ax * w0 * 0.5, y0, at[2] - az * w0 * 0.5],
        [at[0] + ax * w0 * 0.5, y0, at[2] + az * w0 * 0.5],
        [at[0] + ax * w1 * 0.5, y1, at[2] + az * w1 * 0.5],
        [at[0] - ax * w1 * 0.5, y1, at[2] - az * w1 * 0.5],
        k === 1 ? tone : RIBBON_DARK,
      );
    }
  }
}

/**
 * Giro (rad) que põe o eixo x local da peça de lado pro rumo do centro do vale, de onde as estradas e quem chega vêm (rodada 16): jirau,
 * ossada, marca e alforje são largos num eixo só, e com giro sorteado metade deles aparecia de ponta, quando a escada, a fileira de
 * costelas e a travessa se empilham numa linha só. Aqui o x local (cos g, -sen g) fica perpendicular ao rumo do centro.
 */
export const broadside = (x: number, z: number): number => Math.atan2(x, z);

/** Roda `fn` no espaço local de uma peça (giro `rot` em torno do pé) nas DUAS malhas, a de madeira e a de pano: cada `Builder` tem a sua pilha. */
function local(acc: MinorAcc, x: number, z: number, rot: number, fn: () => void): void {
  const y = groundAt(x, z);
  acc.solid.at(x, y, z, rot, () => acc.pale.at(x, y, z, rot, fn));
}

/**
 * O sinal de cada tipo de miúdo: uma peça alta, cada uma com um recorte seu, que se lê até uns 12 m (`MINOR_READ`;
 * a 25 m é uma mancha de 3 colunas entre os arbustos). Alturas em `MINOR_SIGN`. Some quando o miúdo é pego: sinal
 * de pé em lugar vazio é pista que mente.
 */
const MINOR_BUILDERS: Record<MinorKind, (acc: MinorAcc, x: number, z: number, top: number, id: number) => void> = {
  // vara reta com um pano largo no alto: alguém marcou onde largou a aljava
  aljava(acc, x, z, top) {
    const tip = post(acc.solid, x + 0.9, z, stake(x, z, x + 0.9, z, top), 0.15, 0.1, 0.16, WOOD_PALE);
    cloth(acc.pale, tip, 1.5, 0.5, 1.2, CANVAS_PALE);
  },
  // alforje (rodada 16): bolsa de sela DUPLA pendurada numa travessa à altura dos olhos (2 m), num poste de ~3 m. Era um saquinho de
  // 0,6 × 1,2 m no alto de uma estaca fina e ninguém o achava a 8 m. Agora são dois sacos de 0,6 × 0,8 m, de papel liso (sem luz:
  // fica claro mesmo no chão de tinta da mata, onde as manchas de sol eram o único papel), cada um com a ABA em tinta por cima e a
  // fivela em papel na aba: aba e fivela são os vãos de tom oposto que o filtro deixa de longe. Poste e travessa ficam em tinta
  alforje(acc, x, z) {
    local(acc, x, z, broadside(x, z), () => {
      acc.solid.bar([0, -0.3, 0], [0.1, 2.95, 0], 0.24, WOOD, ENDS);
      acc.solid.bar([-0.9, 2.15, 0], [0.9, 2.15, 0], 0.2, WOOD, ENDS);
      for (const sx of [-1, 1]) {
        const cx = sx * 0.6;
        acc.pale.box(0.6, 0.8, 0.46, cx, 1.35, 0, CANVAS_PALE); // o saco
        acc.pale.box(0.66, 0.3, 0.52, cx, 1.9, 0, RIBBON_DARK); // a aba, em tinta, por cima do saco
        for (const sz of [-1, 1]) acc.pale.box(0.2, 0.18, 0.06, cx, 1.95, sz * 0.27, CANVAS_PALE); // a fivela, em papel na aba
      }
    });
  },
  // tufo alto em leque, mais alto que o mato: três lâminas escuras e três claras intercaladas. No chão claro lê a
  // escura, na sombra a clara (um tufo só claro sumia no capim ao sol)
  erva(acc, x, z, top) {
    const [, y] = ground(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI + jit(x, z);
      const ax = Math.cos(a);
      const az = Math.sin(a);
      const dark = k % 2 === 0;
      const w = dark ? ERVA.wide : ERVA.wide * 0.6;
      const h = dark ? top : top * 0.8;
      acc.pale.quad2([x - ax * w, y - 0.1, z - az * w], [x + ax * w, y - 0.1, z + az * w], [x + ax * w * 0.3, y + h, z + az * w * 0.3], [x - ax * w * 0.3, y + h, z - az * w * 0.3], dark ? RIBBON_DARK : CANVAS_PALE);
    }
  },
  // um pano claro, maior que a pedra, amarrado numa vara atrás dela
  pedra(acc, x, z, top) {
    const tip = post(acc.solid, x, z + 0.55, stake(x, z, x, z + 0.55, top), 0, 0.1, 0.14, WOOD_PALE);
    cloth(acc.pale, tip, 1.3, 1.1, 1.1, CANVAS_PALE);
  },
  // estaca em T com ossos pendurados: aviso de caçador
  toca(acc, x, z, top) {
    const tip = post(acc.solid, x + 1.5, z + 0.4, stake(x, z, x + 1.5, z + 0.4, top), 0.1, 0, 0.16, WOOD);
    const y = tip[1] - 0.25;
    acc.solid.bar([tip[0] - 0.8, y, tip[2]], [tip[0] + 0.8, y, tip[2]], 0.13, WOOD, ENDS);
    for (const dx of [-0.6, 0, 0.6]) acc.pale.bar([tip[0] + dx, y, tip[2]], [tip[0] + dx, y - 0.8 - 0.3 * jit(x + dx, z), tip[2]], 0.12, CANVAS_PALE, ENDS);
  },
  // vara vergada ASSIMÉTRICA: nasce no chão de um lado, sobe quase reta e arqueia por cima, e a ponta cai do outro lado
  // com UMA argola GRANDE pendurada no plano da vara (vão de papel de ~1,3 m: mais de 10 colunas a 8 m; duas argolas cruzadas
  // liam como uma bola); uma estaca ao lado. Era um arco
  // simétrico de dois pés, e o filtro o lia como "arco de pedra, um portalzinho"
  laco(acc, x, z, _top, id) {
    // o varal de couro que `sites.ts` põe no pé do miúdo (1,4 × 1,5 m, girado por este sorteio) fica de lado: a laçada sai
    // 2 m ao longo do comprimento dele, com o eixo da vara na espessura do varal. Em cima do varal era um embolado de tinta
    const rack = hash2(id, 5, 91) * 2 * Math.PI;
    const INK = 0.3;
    const off = 2.1;
    const ox = x + Math.cos(rack) * off;
    const oz = z - Math.sin(rack) * off;
    acc.solid.at(ox, groundAt(ox, oz), oz, rack - Math.PI / 2, () => {
      // a vara: curva de Bézier (pé em u = -1,4, ponta em u = 1,2 a 1,9 m), em oito trechos que afinam
      const P0 = [-1.4, -0.3] as const;
      const P1 = [-1.5, 4.1] as const;
      const P2 = [1.2, 2.3] as const;
      const bz = (t: number): V3 => [
        (1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * P1[0] + t * t * P2[0],
        (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * P1[1] + t * t * P2[1],
        0,
      ];
      const N = 8;
      for (let k = 0; k < N; k++) acc.solid.bar(bz(k / N), bz((k + 1) / N), 0.4 - 0.2 * (k / N), INK, ENDS);
      const tip = bz(1);
      const R = 0.8;
      const cy = tip[1] - 0.3 - R; // o centro da argola: a corda curta e a argola logo abaixo
      acc.solid.bar(tip, [tip[0], cy + R + 0.05, 0], 0.14, INK, ENDS); // a corda
      const M = 12;
      for (const [rx, rz] of [[1, 0]] as const) {
        for (let k = 0; k < M; k++) {
          const a0 = (k / M) * 2 * Math.PI;
          const a1 = ((k + 1) / M) * 2 * Math.PI;
          acc.solid.bar(
            [tip[0] + rx * Math.cos(a0) * R, cy + Math.sin(a0) * R, rz * Math.cos(a0) * R],
            [tip[0] + rx * Math.cos(a1) * R, cy + Math.sin(a1) * R, rz * Math.cos(a1) * R],
            0.28,
            INK,
            ENDS,
          );
        }
      }
      // a estaca onde a ponta da corda se prende, ao lado da vara
      acc.solid.bar([2.7, -0.3, 0.3], [2.65, 0.95, 0.3], 0.3, INK, ENDS);
    });
  },
  // marca de batedor (rodada 17): UM poste só, torto (dois lanços que dobram no meio), e TRÊS tiras de pano penduradas de um lado só, abertas
  // em leque (quase em pé, meio de lado, quase deitada pelo vento) a alturas diferentes. Na rodada 16 era um poste com travessa de 4,2 m e as
  // tiras penduradas dela: "portão" (74). Sem travessa não há moldura: o que lê é um tronco tombado pra um lado com trapos amarrados no alto. Dois
  // planos cruzados por tira (lê de qualquer rumo); gira com o miúdo
  marca(acc, x, z) {
    const rot = broadside(x, z);
    local(acc, x, z, rot, () => {
      // o poste: dois lanços grossos que dobram a 1,5 m (o de baixo pende pra -x, o de cima volta); o pé fica a 0 e o topo a 3,7 m
      const knee: V3 = [-0.35, 1.5, 0];
      const topPt: V3 = [0.05, 3.7, 0];
      acc.solid.bar([0, -0.3, 0], knee, MARCA_POST, 0.3, ENDS | BOT);
      acc.solid.bar(knee, topPt, MARCA_POST * 0.85, 0.3, ENDS);
      // as tiras saem do poste em +x (um lado só), amarradas em três alturas, e abrem em leque
      const strips: readonly { y: number; len: number; swing: number; tone: number }[] = [
        { y: 3.45, len: 2.0, swing: 0.2, tone: CANVAS_PALE },
        { y: 3.0, len: 1.8, swing: 0.75, tone: RIBBON_DARK },
        { y: 2.5, len: 1.6, swing: 1.3, tone: CANVAS_PALE },
      ];
      const px = (y: number): number => knee[0] + ((topPt[0] - knee[0]) * (y - knee[1])) / (topPt[1] - knee[1]); // x do poste na altura y
      for (const s of strips) {
        const w0 = 0.55;
        const w1 = 0.45;
        const dx = Math.sin(s.swing) * s.len;
        const dy = Math.cos(s.swing) * s.len;
        const x0 = px(s.y) + MARCA_POST * 0.5;
        // plano ao longo de +x e plano perpendicular; a borda de baixo tem o entalhe do rabo de andorinha
        for (const [ax, az] of [[1, 0], [0, 1]] as const) {
          const P = (w: number, d: number, h: number): V3 => [x0 + d + ax * w, h, az * w];
          const tl = P(-w0 / 2, 0, s.y);
          const tr = P(w0 / 2, 0, s.y);
          const br = P(w1 / 2, dx, s.y - dy);
          const nt = P(0, dx, s.y - dy + 0.4);
          const bl = P(-w1 / 2, dx, s.y - dy);
          for (const [p, q, r] of [[tl, tr, br], [tl, br, nt], [tl, nt, bl]] as const) {
            acc.pale.tri(p, q, r, s.tone);
            acc.pale.tri(p, r, q, s.tone);
          }
        }
      }
    });
  },
  // jirau (rodada 16): plataforma de caçador ALTA e ABERTA: piso FINO (0,25 m) a 3,5 m sobre QUATRO estacas esguias e afastadas (2,4 × 1,8 m,
  // com vão de papel embaixo) e uma escada de mão inclinada por FORA, que passa 1 m do piso. Sem telhado nem guarda cheia (só uma
  // mureta baixa de um lado): era um piso grosso a 2,5 m e as personas leram "quiosque". O que o diz jirau é o piso fino bem no alto
  // e a escada comprida de degraus separados
  jirau(acc, x, z) {
    // tudo sem luz (as duas malhas giram juntas): o piso em papel (contra a copa escura de trás é uma tábua clara e fina) e estacas,
    // mureta e escada em tinta lisa (contra o chão e o céu de papel)
    local(acc, x, z, broadside(x, z), () => {
      const H = 3.5;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) acc.pale.bar([sx * 1.25, -0.5, sz * 0.95], [sx * 1.15, H, sz * 0.9], 0.3, RIBBON_DARK, ENDS);
      acc.pale.box(3.0, 0.25, 2.4, 0, H - 0.1, 0, CANVAS_PALE); // o piso, fino e claro
      acc.pale.box(0.2, 0.7, 2.4, -1.4, H + 0.15, 0, RIBBON_DARK); // a mureta do fundo
      // a escada: montantes do chão (a 2,7 m do centro) até 1 m acima do piso, e seis degraus
      const foot = 2.7;
      const head = 1.6;
      const topH = H + 1.0;
      for (const sz of [-0.4, 0.4]) acc.pale.bar([foot, -0.3, sz], [head, topH, sz], 0.18, RIBBON_DARK, ENDS);
      for (let k = 1; k <= 6; k++) {
        const t = k / 7;
        const px = foot + (head - foot) * t;
        const py = -0.3 + (topH + 0.3) * t;
        acc.pale.bar([px, py, -0.45], [px, py, 0.45], 0.16, RIBBON_DARK, ENDS);
      }
    });
  },
  // colmeia de palha (cesto bojudo, MAIS LARGO que alto) num banco de pedra, com o furo de entrada, e ao lado um tronco morto
  // fino com a forquilha (o sinal tem de passar de ~3,7 m: `MINOR_SIGN`). Era um tronco oco grosso de 4 m: lia como monólito
  colmeia(acc, x, z) {
    const INK = 0.3;
    local(acc, x, z, jit(x, z) * Math.PI, () => {
      // o banco: duas pedras e uma laje
      for (const sx of [-0.6, 0.6]) acc.solid.prism(0.75, 0.9, 0.6, 0.75, 0.7, sx, -0.2, 0, STONE_DK);
      acc.solid.box(2.0, 0.3, 1.1, 0, 0.5, 0, STONE_DK);
      // o cesto: fiadas que se projetam (a faixa horizontal é o degrau entre elas); 1,5 m de largura, ~1,1 m de altura
      const rad = [0.62, 0.72, 0.78, 0.76, 0.7, 0.6, 0.44, 0.22];
      // as fiadas se alternam: tinta e papel (a faixa clara é o que diz "palha trançada em voltas")
      // 8 lados e sem a tampa de baixo (cada fiada assenta na de baixo ou na laje: nunca se vê): eram 40 triângulos por fiada, são 24,
      // e com 29 colmeias no vale o sinal delas sozinho pesava 12 mil triângulos em toda cena
      rad.forEach((r, k) => (k % 2 === 1 && k < 6 ? acc.pale : acc.solid).cyl(r, r * 0.93, 0.19, HIVE_SIDES, 0, 0.8 + k * 0.17, 0, k % 2 === 1 && k < 6 ? CANVAS_PALE : INK, { skip: BOT }));
      acc.solid.box(0.4, 0.34, 0.2, 0, 0.88, 0.62, INK); // o furo de entrada, em tinta sobre a faixa clara
      // o tronco morto: fino, de pé, com a forquilha no alto
      acc.solid.cyl(0.28, 0.17, 4.1, 6, -1.7, -0.3, 0.3, INK);
      acc.solid.bar([-1.7, 3.0, 0.3], [-0.95, 3.85, 0.3], 0.2, INK, ENDS);
      acc.solid.bar([-1.7, 3.3, 0.3], [-2.4, 3.95, 0.3], 0.18, INK, ENDS);
    });
  },
  // ossada de alce (rodada 17): cinco costelas grossas em fila (o pente que já lia), o CRÂNIO de lado (massa clara com a órbita escura e o
  // focinho comprido: borda de tinta e miolo de papel, lê contra mata escura e contra chão claro) e a galhada em DUAS PÁS separadas por vão
  // de céu, uma pra cada lado do crânio (de lado se veem as duas, de frente também). Na 16 as pás ficavam uma atrás da outra e o crânio era
  // um bloco de tinta que a mata comia (90). Barras sem tampa nos cotovelos (prolongadas, sem fresta) e com tampa nos pés das costelas
  ossada(acc, x, z) {
    const INK = RIBBON_DARK; // tinta lisa, sem luz: com luz o osso pegava meio-tom e virava um borrão pontilhado
    const PALE = CANVAS_PALE;
    const o = acc.pale;
    local(acc, x, z, broadside(x, z), () => {
      o.bar([-0.85, 0.15, 0], [3.4, 0.15, 0], 0.3, INK, BOT | BACK); // a espinha (a tampa de trás à vista, a da frente no crânio)
      // CINCO costelas (não seis) a 0,8 m uma da outra: de lado, com 0,22 m de grossura, sobra um vão de 0,58 m (3 a 5 células a 8 m);
      // cada arco é de quatro barras, prolongadas nas juntas (senão a dobra deixa uma cunha aberta) e fechadas só nos dois pés
      const heights = [1.15, 1.4, 1.45, 1.3, 1.0];
      heights.forEach((hk, k) => {
        const px = -0.1 + k * 0.8;
        const S = RIB_SEGMENTS;
        const pt = (j: number): V3 => {
          const a = (j / S) * Math.PI;
          return [px, 0.15 + Math.sin(a) * hk, Math.cos(a) * 0.85];
        };
        for (let j = 0; j < S; j++) {
          const p = pt(j);
          const q = pt(j + 1);
          const dy = q[1] - p[1];
          const dz = q[2] - p[2];
          const len = Math.hypot(dy, dz);
          const e = RIB_JOINT / len;
          const from: V3 = j === 0 ? p : [p[0], p[1] - dy * e, p[2] - dz * e];
          const to: V3 = j === S - 1 ? q : [q[0], q[1] + dy * e, q[2] + dz * e];
          o.bar(from, to, 0.22, INK, (j === 0 ? 0 : BACK) | (j === S - 1 ? 0 : FRONT));
        }
      });
      // o crânio: cabeça e focinho em caixas de tinta, com um painel de papel em cada lado e a órbita em tinta no painel
      const side = (x0: number, x1: number, y0: number, y1: number, zz: number, tone: number): void => {
        for (const sz of [-1, 1]) o.quad([x0, y0, sz * zz], [x1, y0, sz * zz], [x1, y1, sz * zz], [x0, y1, sz * zz], tone, [0, 0, sz]);
      };
      o.box(1.2, 1.0, 0.8, SKULL.x, 0, 0, INK, { skip: BOT });
      o.box(1.2, 0.55, 0.5, SKULL.x - 1.2, 0, 0, INK, { skip: BOT });
      side(SKULL.x - 0.48, SKULL.x + 0.48, 0.14, 0.86, 0.401, PALE); // o painel da cabeça
      side(SKULL.x - 1.7, SKULL.x - 0.75, 0.1, 0.45, 0.251, PALE); // o do focinho
      side(SKULL.x - 0.42, SKULL.x - 0.04, 0.46, 0.84, 0.402, INK); // a órbita
      // a galhada: uma haste de tinta pra cada lado do crânio e, no alto, a pá (miolo de papel, borda de tinta) com duas pontas
      for (const sd of [-1, 1]) {
        const cx = SKULL.x + sd * ANTLER.reach;
        const z = -sd * ANTLER.z;
        o.bar([SKULL.x + sd * 0.25, 0.7, z * 0.5], [cx, ANTLER.y, z], 0.3, INK, ENDS);
        // a pá é um leque: estreita na haste e larga em cima (um trapézio de cabeça pra baixo), com o miolo de papel
        o.prism(ANTLER.base, 0.3, ANTLER.w, 0.3, ANTLER.h, cx, ANTLER.y, z, INK, { skip: BOT });
        const half = (y: number): number => (ANTLER.base + ((ANTLER.w - ANTLER.base) * (y - ANTLER.y)) / ANTLER.h) / 2 - 0.12;
        const y0 = ANTLER.y + 0.12;
        const y1 = ANTLER.y + ANTLER.h - 0.12;
        for (const sz of [-1, 1]) {
          const zz = z + sz * 0.151;
          o.quad([cx - half(y0), y0, zz], [cx + half(y0), y0, zz], [cx + half(y1), y1, zz], [cx - half(y1), y1, zz], PALE, [0, 0, sz]);
        }
        for (const u of [-0.5, 0.5]) o.bar([cx + u, ANTLER.y + ANTLER.h - 0.1, z], [cx + u * 1.3, ANTLER.y + ANTLER.h + 0.85, z], 0.24, INK, ENDS);
      }
    });
  },
};

type SignBuilder = (c: Ctx) => void;

const BUILDERS: Record<FindKind, SignBuilder> = {
  // mastro alto e reto com bandeira, na crista: o marco de pedras já existe, o sinal sobe acima dele
  mirante({ acc, fr }) {
    const x = fr.x(0.4, -2.6);
    const z = fr.z(0.4, -2.6);
    const top = pole(acc, x, z, 11, 0.3, 0, 0.5, WOOD);
    const [, y] = ground(x, z);
    acc.solid.bar([x + 0.2 - 1.6, y + 9.4, z], [x + 0.2 + 1.6, y + 9.4, z], 0.26, WOOD_PALE, ENDS);
    for (let k = 0; k < 3; k++) {
      const an = (k * 2.1) + jit(x, z) * 2;
      rock(acc, x + Math.cos(an) * 0.45, z + Math.sin(an) * 0.45, 0.5, STONE_DK, k);
    }
    flag(acc, [top[0], top[1] - 0.2, top[2]], 6, 3.2, CLOTH);
    lantern(acc, [top[0], top[1] + 0.45, top[2]]);
  },

  // arcos da cobertura de lona (de pé, inclinados) e um mastro torto com trapo
  carroca({ acc, fr }) {
    const R = 2.1;
    const hoop = (c: number, lean: number): V3[] => {
      const pts: V3[] = [];
      for (let k = 0; k <= 5; k++) {
        const th = (k / 5) * Math.PI;
        const a = -2.2 + R - R * Math.cos(th); // pé esquerdo em a = -2,2, pé direito em a = 1,4
        const x = fr.x(a + Math.sin(th) * R * lean, c);
        const z = fr.z(a + Math.sin(th) * R * lean, c);
        pts.push([x, groundAt(x, z) + Math.sin(th) * R * 1.05 - 0.15, z]);
      }
      return pts;
    };
    const hoops = [hoop(-1.4, 0.18), hoop(0, 0.18), hoop(1.4, 0.18)];
    for (const h of hoops) {
      for (let k = 0; k < 5; k++) acc.solid.bar(h[k], h[k + 1], 0.16, WOOD, ENDS);
      for (const p of h) acc.extraTop = Math.max(acc.extraTop, p[1]);
    }
    // lona clara esticada entre os arcos, rasgada no alto (a falha deixa ver o céu)
    for (let h = 0; h < 2; h++) {
      for (let k = 0; k < 5; k++) {
        if (h === 1 && k === 2) continue;
        const a = hoops[h][k];
        const b = hoops[h + 1][k];
        const a2 = hoops[h][k + 1];
        const b2 = hoops[h + 1][k + 1];
        acc.pale.quad2(a, b, b2, a2, CANVAS_PALE);
      }
    }
    const top = pole(acc, fr.x(1.6, 3), fr.z(1.6, 3), 9, 1.4, 0.3, 0.36, WOOD);
    flag(acc, [top[0], top[1] - 0.15, top[2]], 2.5, 1.5, CLOTH);
  },

  // cruz torta de ~4 m sobre um monte de pedras
  cova({ acc, fr }) {
    const x = fr.x(1.6, -0.3);
    const z = fr.z(1.6, -0.3);
    for (let k = 0; k < 5; k++) {
      const an = k * 1.3 + jit(x, z);
      rock(acc, x + Math.cos(an) * 0.7, z + Math.sin(an) * 0.7, 0.55 + 0.2 * jit(k, x), k % 2 ? STONE : STONE_DK, k);
    }
    const top = pole(acc, x, z, 4.0, 0.7, 0.2, 0.3, WOOD);
    const [, y] = ground(x, z);
    // braço da cruz, torto, a ~3 m
    const bx = x + 0.7 * 0.75;
    const bz = z + 0.2 * 0.75;
    acc.solid.bar([bx - 0.7, y + 3.05, bz - 0.2], [bx + 0.8, y + 2.75, bz + 0.15], 0.18, WOOD_PALE, ENDS);
    acc.extraTop = Math.max(acc.extraTop, top[1]);
  },

  // coluna quebrada de ~6,4 m no meio do entulho, com os tambores caídos ao pé
  ruina({ acc, fr }) {
    const x = fr.x(-3, 3.2);
    const z = fr.z(-3, 3.2);
    const [, y] = ground(x, z);
    acc.solid.box(1.5, 0.4, 1.5, x, y - 0.1, z, STONE_DK, { skip: BOT });
    acc.solid.cyl(0.62, 0.54, 4.3, 8, x, y + 0.3, z, STONE);
    // o pedaço de cima, deslocado e torto: a quebra
    acc.solid.cyl(0.54, 0.5, 1.9, 8, x + 0.12, y + 4.55, z, STONE, { rz: -0.1, skip: BOT });
    acc.solid.prism(1.1, 1.1, 0.9, 0.9, 0.35, x + 0.2, y + 6.1, z, STONE_DK, { rz: -0.12, skip: BOT });
    acc.extraTop = Math.max(acc.extraTop, y + 6.5);
    for (const [a, c, rot] of [
      [1.9, 0.8, 0.3],
      [-0.8, 1.9, 1.2],
    ] as const) {
      const dx = x + Math.cos(rot) * a;
      const dz = z + Math.sin(rot) * c;
      acc.solid.cyl(0.52, 0.52, 1.1, 8, dx, groundAt(dx, dz) + 0.52, dz, STONE, { rz: Math.PI / 2, ry: rot });
    }
  },

  // mastro cravado na margem, ao lado do bote, com a vela rasgada
  bote({ acc, fr, sites }) {
    const boat = sites.find((s) => s.find === fr.f.id && s.kind === "boat");
    const bx = boat?.x ?? fr.f.x;
    const bz = boat?.z ?? fr.f.z;
    // pra dentro da terra: na direção do centro do achado
    const dx = fr.f.x - bx;
    const dz = fr.f.z - bz;
    const l = Math.hypot(dx, dz) || 1;
    const x = bx + (dx / l) * 2.6;
    const z = bz + (dz / l) * 2.6;
    const top = pole(acc, x, z, 6.8, 0.3, 0.1, 0.26, WOOD);
    const [, y] = ground(x, z);
    acc.solid.bar([x - 1.1, y + 4.4, z], [x + 1.3, y + 4.5, z + 0.1], 0.1, WOOD_PALE, ENDS);
    rock(acc, x + 0.5, z + 0.3, 0.45, STONE_DK, 1);
    rock(acc, x - 0.4, z - 0.4, 0.4, STONE, 2);
    flag(acc, [x, y + 5.2, z], 2.8, 3.4, CANVAS);
    acc.extraTop = Math.max(acc.extraTop, top[1]);
  },

  // continua escondido: só um trapo amarrado numa estaca baixa
  esconderijo({ acc, fr }) {
    const x = fr.x(-2.6, 1.8);
    const z = fr.z(-2.6, 1.8);
    const top = pole(acc, x, z, 3.2, 0.15, 0, 0.14, WOOD);
    flag(acc, [top[0], top[1] - 0.1, top[2]], 1.1, 0.6, CLOTH);
  },

  // menir de ~8 m com um sulco em acento nas quatro faces
  altar({ acc, fr }) {
    const x = fr.x(1.8, 0);
    const z = fr.z(1.8, 0);
    const [, y] = ground(x, z);
    acc.solid.prism(1.5, 1.0, 0.75, 0.55, 8.4, x, y - 0.3, z, STONE, { ry: fr.phi });
    rock(acc, x + 0.9, z - 0.7, 0.9, STONE_DK, 1);
    rock(acc, x - 0.8, z + 0.8, 0.7, STONE, 2);
    acc.extraTop = Math.max(acc.extraTop, y + 8.1);
    acc.accent.box(0.28, 3.2, 0.9, x, y + 2.2, z, 1, { ry: fr.phi });
    acc.accent.box(1.4, 1.8, 0.28, x, y + 3.2, z, 1, { ry: fr.phi });
  },

  // cabana do eremita: aceso, a fumaça sobe da boca da chaminé; apagado, um varapau torto com pano
  eremita({ acc, fr, sites }) {
    const hut = sites.find((s) => s.find === fr.f.id && s.kind === "hut");
    if (promisesSmoke(fr.f) && hut) {
      // a chaminé fica no canto de trás da cabana (ver `hut` em structures.ts), acima do telhado
      const hw = hut.w / 2 - 0.55;
      const lx = hw - 0.3;
      const lz = -hw + 0.3;
      const c = Math.cos(hut.rot);
      const s = Math.sin(hut.rot);
      const base: V3 = [hut.x + lx * c + lz * s, hut.y + hut.h + 0.1, hut.z - lx * s + lz * c];
      acc.smoke.push(base);
      acc.extraTop = Math.max(acc.extraTop, base[1] + SMOKE_RISE);
    } else {
      const x = fr.x(0.5, 4.8);
      const z = fr.z(0.5, 4.8);
      const t1 = pole(acc, x, z, 5.2, -0.6, 0.1, 0.24, WOOD);
      const t2: V3 = [t1[0] + 0.9, t1[1] + 3.3, t1[2] - 0.1];
      acc.solid.bar(t1, t2, 0.2, WOOD, ENDS);
      acc.extraTop = Math.max(acc.extraTop, t2[1]);
      flag(acc, [t2[0], t2[1] - 0.2, t2[2]], 2.4, 1.8, CLOTH);
    }
  },
};

// ---- a classe --------------------------------------------------------------------------------

export class FindSigns {
  readonly group = new THREE.Group();
  readonly info: SignInfo[] = [];
  /** o sinal alto de cada miúdo: até onde sobe acima do chão dele (m) */
  readonly minorInfo: { id: number; kind: MinorKind; top: number }[] = [];
  /** o trecho de cada miúdo nas duas malhas de sinal (índices no vetor de posições), pra apagar quando é pego */
  private minorSpans: { id: number; kind: MinorKind; solid: [number, number]; pale: [number, number]; gone: boolean }[] = [];
  private minorSolid: THREE.BufferAttribute | null = null;
  private minorPale: THREE.BufferAttribute | null = null;
  private takenSeen = -1;
  /** Sobe quando um sinal alto some (miúdo pego): a sombra dele precisa sair do mapa de sombra. */
  revision = 0;
  /** tudo o que se mexe: nunca projeta sombra (o mapa de sombra só se refaz quando algo muda) */
  readonly animated: THREE.Mesh[] = [];
  private flags: FlagSpec[] = [];
  private flagPos: THREE.BufferAttribute;
  private flagNor: THREE.BufferAttribute;
  private smoke: THREE.InstancedMesh | null = null;
  private smokeAt: V3[] = [];
  private beads: THREE.InstancedMesh;
  private glints: THREE.InstancedMesh;
  private lanterns: V3[] = [];
  /** brilho do que ainda não foi pego: baú de achado (0), miúdo (1) ou marco não lido (2) */
  private sparks: Spark[] = [];
  private dummy = new THREE.Object3D();
  private smokeMat = new THREE.MeshBasicMaterial({ fog: false });
  private grooveMat = new THREE.MeshBasicMaterial({ fog: false });
  private paleMat = new THREE.MeshBasicMaterial({ vertexColors: true });

  constructor(
    finds: readonly Find[],
    sites: readonly Site[],
    marks: readonly { x: number; z: number }[] = [],
    minors: readonly { id: number; kind: MinorKind; x: number; z: number; top: number }[] = [],
  ) {
    const acc = new Acc();
    const sparkOf: Spark[] = [];
    for (const f of finds) {
      const fixed = [acc.solid, acc.accent, acc.pale];
      const trisBefore = fixed.reduce((n, b) => n + b.triCount, 0);
      const starts = fixed.map((b) => b.pos.length);
      const flags0 = acc.flags.length;
      const smoke0 = acc.smoke.length;
      const lanterns0 = acc.lanterns.length;
      acc.extraTop = -Infinity;
      const gy = groundAt(f.x, f.z);
      BUILDERS[f.kind]({ acc, fr: new Frame(f), sites });
      let top = acc.extraTop;
      fixed.forEach((b, n) => {
        for (let i = starts[n] + 1; i < b.pos.length; i += 3) top = Math.max(top, b.pos[i]);
      });
      const chest = sites.find((s) => s.find === f.id && s.kind === "chest");
      if (chest) sparkOf.push({ id: f.id, set: 0, at: [chest.x, chest.y + 1.25, chest.z] });
      const nFlags = acc.flags.length - flags0;
      const nSmoke = acc.smoke.length - smoke0;
      const nLant = acc.lanterns.length - lanterns0;
      this.info.push({
        id: f.id,
        kind: f.kind,
        top: top - gy,
        tris: fixed.reduce((n, b) => n + b.triCount, 0) - trisBefore + nFlags * FLAG_SEG * 4 + nSmoke * PUFFS * PUFF_TRIS + (nLant + (chest ? 1 : 0)) * BEAD_TRIS,
        smoke: nSmoke > 0,
        flags: nFlags,
      });
    }
    marks.forEach((m, i) => {
      ribbon(acc, m.x, m.z);
      sparkOf.push({ id: i, set: 2, at: [m.x, groundAt(m.x, m.z) + 2.3, m.z] });
    });
    const macc: MinorAcc = { solid: new Builder(), pale: new Builder() };
    for (const m of minors) {
      const fixed = [macc.solid, macc.pale];
      const starts = fixed.map((b) => b.pos.length);
      MINOR_BUILDERS[m.kind](macc, m.x, m.z, MINOR_SIGN[m.kind].top, m.id);
      let top = -Infinity;
      fixed.forEach((b, n) => {
        for (let i = starts[n] + 1; i < b.pos.length; i += 3) top = Math.max(top, b.pos[i]);
      });
      this.minorInfo.push({ id: m.id, kind: m.kind, top: top - groundAt(m.x, m.z) });
      this.minorSpans.push({ id: m.id, kind: m.kind, solid: [starts[0], macc.solid.pos.length], pale: [starts[1], macc.pale.pos.length], gone: false });
      sparkOf.push({ id: m.id, set: 1, at: [m.x, groundAt(m.x, m.z) + m.top + 0.45, m.z] });
    }
    this.flags = acc.flags;
    this.smokeAt = acc.smoke;
    this.lanterns = acc.lanterns;
    this.sparks = sparkOf;

    // sólido fixo: uma malha pra todos os sinais
    const solidGeo = acc.solid.build();
    const solid = new THREE.Mesh(solidGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    solid.castShadow = true;
    solid.receiveShadow = true;
    solid.name = "signs:solid";
    this.group.add(solid);

    // pano claro (lona da carroça): sem luz, o tom anda com o dia
    if (acc.pale.triCount > 0) {
      const m = new THREE.Mesh(acc.pale.build(), this.paleMat);
      m.castShadow = true;
      m.name = "signs:pale";
      this.group.add(m);
    }

    // sinais dos miúdos: duas malhas só deles (o trecho de cada um some quando é pego)
    if (macc.solid.triCount > 0) {
      const m = new THREE.Mesh(macc.solid.build(), solid.material);
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = "signs:minors";
      m.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.minorSolid = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      this.group.add(m);
    }
    if (macc.pale.triCount > 0) {
      const m = new THREE.Mesh(macc.pale.build(), this.paleMat);
      m.castShadow = true;
      m.name = "signs:minorsPale";
      m.userData.geoMaterial = CUT_GEO_MATERIAL;
      this.minorPale = m.geometry.getAttribute("position") as THREE.BufferAttribute;
      this.group.add(m);
    }

    // acento fixo (sulco do menir): só posição, sem luz
    if (acc.accent.triCount > 0) {
      const g = acc.accent.build();
      for (const name of ["normal", "color"]) g.deleteAttribute(name);
      const m = new THREE.Mesh(g, this.grooveMat);
      m.layers.set(NO_OUTLINE_LAYER);
      m.name = "signs:accent";
      this.group.add(m);
    }

    // bandeiras: vértices atualizados no lugar a cada quadro
    const flagMesh = this.buildFlags();
    this.flagPos = flagMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    this.flagNor = flagMesh.geometry.getAttribute("normal") as THREE.BufferAttribute;
    if (this.flags.length > 0) this.group.add(flagMesh);
    this.animated.push(flagMesh);

    // fumaça: um tufo achatado por instância
    if (this.smokeAt.length > 0) {
      const mesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1, 0),
        this.smokeMat,
        this.smokeAt.length * PUFFS,
      );
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = "signs:smoke";
      this.smoke = mesh;
      this.group.add(mesh);
      this.animated.push(mesh);
    }

    // brilho de baú, miúdo e marco: losango meio papel, meio tinta (o acento é do fogo e do golpe, não do prêmio)
    this.glints = new THREE.InstancedMesh(glintGeometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false }), Math.max(1, this.sparks.length));
    this.glints.frustumCulled = false;
    this.glints.count = 0;
    this.glints.name = "signs:glints";
    this.group.add(this.glints);
    this.animated.push(this.glints);
    // lanternas dos mastros: losangos em acento
    this.beads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), farGlowMaterial("piece"), Math.max(1, this.lanterns.length));
    this.beads.layers.set(NO_OUTLINE_LAYER);
    this.beads.frustumCulled = false;
    this.beads.castShadow = false;
    this.beads.count = 0;
    this.beads.name = "signs:beads";
    this.group.add(this.beads);
    this.animated.push(this.beads);
    for (const m of this.animated) m.castShadow = false;
    this.update(0, { x: 0, y: -1e5, z: 0 }, 1, []);
  }

  /** Faixas de pano: cada uma com `FLAG_SEG` segmentos, duas faces (frente e verso, pra ter pano dos dois lados). */
  private buildFlags(): THREE.Mesh {
    const n = Math.max(1, this.flags.length);
    const perFace = (FLAG_SEG + 1) * 2;
    const verts = n * perFace * 2;
    const pos = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const idx: number[] = [];
    for (let f = 0; f < this.flags.length; f++) {
      const fl = this.flags[f];
      for (let side = 0; side < 2; side++) {
        const b = (f * 2 + side) * perFace;
        for (let v = 0; v < perFace; v++) {
          const shade = fl.tone * (side ? 0.85 : 1) * (0.85 + 0.3 * jit(f, v));
          col.set([shade, shade, shade], (b + v) * 3);
        }
        for (let k = 0; k < FLAG_SEG; k++) {
          const t0 = b + 2 * k;
          const b0 = t0 + 1;
          const t1 = t0 + 2;
          const b1 = t0 + 3;
          if (side === 0) idx.push(t0, b0, t1, t1, b0, b1);
          else idx.push(t0, t1, b0, t1, b1, b0);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    const p = new THREE.BufferAttribute(pos, 3);
    const nn = new THREE.BufferAttribute(nor, 3);
    p.setUsage(THREE.DynamicDrawUsage);
    nn.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", p);
    geo.setAttribute("normal", nn);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.name = "signs:flags";
    return mesh;
  }

  /** Por quadro: balança as bandeiras, sobe a fumaça, cresce as lanternas de noite e acende o baú que falta abrir. Sem alocar. */
  update(
    clock: number,
    cam: { x: number; y: number; z: number },
    day: number,
    found: readonly number[],
    taken: readonly number[] = NONE,
    read: readonly number[] = NONE,
  ): void {
    this.updateFlags(clock, cam.x, cam.z);
    this.paleMat.color.setScalar(PALE_NIGHT + (1 - PALE_NIGHT) * day);
    this.smokeMat.color.setScalar(SMOKE_NIGHT + (SMOKE_DAY - SMOKE_NIGHT) * day);
    // o sulco do menir só brilha de noite (a pista diz isso); de dia é um risco de tinta na pedra
    this.grooveMat.color.copy(GROOVE_DAY).lerp(GROOVE_NIGHT, Math.min(1, Math.max(0, (0.5 - day) / 0.3)));
    this.updateSmoke(clock);
    if (taken.length !== this.takenSeen) this.hideTaken(taken);
    this.updateBeads(clock, cam, day, found, taken, read);
  }

  /** Apaga (colapsa num ponto) o sinal alto dos miúdos já pegos. Só roda quando a lista muda; pego não volta. */
  private hideTaken(taken: readonly number[]): void {
    this.takenSeen = taken.length;
    for (const sp of this.minorSpans) {
      if (sp.gone || !taken.includes(sp.id) || MINOR_PERMANENT.has(sp.kind)) continue; // jirau, árvore oca e ossada são a coisa, não um aviso
      sp.gone = true;
      this.revision++;
      for (const [attr, [from, to]] of [[this.minorSolid, sp.solid], [this.minorPale, sp.pale]] as const) {
        if (!attr || to <= from) continue;
        const arr = attr.array as Float32Array;
        for (let i = from; i < to; i += 3) {
          arr[i] = arr[from];
          arr[i + 1] = arr[from + 1];
          arr[i + 2] = arr[from + 2];
        }
        attr.needsUpdate = true;
      }
    }
  }

  /** Quantos triângulos de sinal alto o miúdo `id` ainda desenha (0 depois de pego). */
  minorSignTris(id: number): number {
    const sp = this.minorSpans.find((m) => m.id === id);
    if (!sp || sp.gone) return 0;
    return (sp.solid[1] - sp.solid[0] + sp.pale[1] - sp.pale[0]) / 9;
  }

  private updateFlags(t: number, cx: number, cz: number): void {
    if (this.flags.length === 0) return;
    const pos = this.flagPos.array as Float32Array;
    const nor = this.flagNor.array as Float32Array;
    const perFace = (FLAG_SEG + 1) * 2;
    let any = false;
    for (let f = 0; f < this.flags.length; f++) {
      const fl = this.flags[f];
      const ddx = fl.x - cx;
      const ddz = fl.z - cz;
      if (ddx * ddx + ddz * ddz > FLAG_RANGE * FLAG_RANGE) continue;
      any = true;
      const yaw = fl.yaw + 0.3 * Math.sin(t * 0.31 + fl.phase);
      const ax = Math.cos(yaw);
      const az = Math.sin(yaw);
      const nx = -az;
      const nz = ax;
      const gust = 0.75 + 0.25 * Math.sin(t * 0.9 + fl.phase * 1.7);
      for (let k = 0; k <= FLAG_SEG; k++) {
        const s = k / FLAG_SEG;
        const wave = Math.sin(t * 5.5 * gust - s * 5.2 + fl.phase) * 0.2 * fl.len * s;
        const along = fl.len * s * (1 - 0.1 * s * Math.abs(Math.sin(t * 2.3 + fl.phase)));
        const tx = fl.x + ax * along + nx * wave;
        const tz = fl.z + az * along + nz * wave;
        const ty = fl.y - fl.len * 0.08 * s * s * (1 + Math.sin(t * 3.1 + fl.phase));
        const drop = fl.hgt * fl.drops[k];
        for (let side = 0; side < 2; side++) {
          const o = ((f * 2 + side) * perFace + 2 * k) * 3;
          const sg = side ? -1 : 1;
          pos[o] = tx;
          pos[o + 1] = ty;
          pos[o + 2] = tz;
          pos[o + 3] = tx + nx * wave * 0.25;
          pos[o + 4] = ty - drop;
          pos[o + 5] = tz + nz * wave * 0.25;
          for (let v = 0; v < 2; v++) {
            nor[o + v * 3] = nx * sg;
            nor[o + v * 3 + 1] = 0;
            nor[o + v * 3 + 2] = nz * sg;
          }
        }
      }
    }
    if (any) {
      this.flagPos.needsUpdate = true;
      this.flagNor.needsUpdate = true;
    }
  }

  private updateSmoke(t: number): void {
    const mesh = this.smoke;
    if (!mesh) return;
    const d = this.dummy;
    const wx = Math.cos(WIND_YAW);
    const wz = Math.sin(WIND_YAW);
    let n = 0;
    for (let s = 0; s < this.smokeAt.length; s++) {
      const [bx, by, bz] = this.smokeAt[s];
      for (let k = 0; k < PUFFS; k++) {
        const u = (t * SMOKE_RATE + k / PUFFS + s * 0.37) % 1;
        const r = puffRadius(u, k);
        const drift = plumeDrift(u);
        const sway = Math.sin(t * 0.8 + k * 1.9 + s) * 0.7 * u;
        d.position.set(bx + wx * drift - wz * sway, by + plumeRise(u), bz + wz * drift + wx * sway);
        // cada tufo de um jeito: o icosaedro igual e alinhado é o que fazia a coluna parecer torneada
        d.rotation.set(k * 2.3 + s, k * 1.3 + t * 0.1, k * 0.9);
        d.scale.set(r, r * 0.8, r);
        d.updateMatrix();
        mesh.setMatrixAt(n++, d.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private updateBeads(
    t: number,
    cam: { x: number; y: number; z: number },
    day: number,
    found: readonly number[],
    taken: readonly number[],
    read: readonly number[],
  ): void {
    const d = this.dummy;
    d.rotation.set(0, 0, 0);
    let n = 0;
    const night = 1 - day;
    for (let i = 0; i < this.lanterns.length; i++) {
      const [x, y, z] = this.lanterns[i];
      const dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      // só de noite cresce, e no máximo ×3: de dia o acento crescido vira quadrado solto no céu
      const grow = 1 + (LANTERN_GROW - 1) * night * Math.min(1, dist / LANTERN_FAR);
      d.position.set(x, y, z);
      d.scale.setScalar(LANTERN_R * grow * (1 + 0.08 * Math.sin(t * 3 + i)));
      d.rotation.y = t * 0.6 + i;
      d.updateMatrix();
      this.beads.setMatrixAt(n++, d.matrix);
    }
    this.beads.count = n;
    this.beads.visible = n > 0;
    this.beads.instanceMatrix.needsUpdate = n > 0;
    n = 0;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const dist = Math.hypot(sp.at[0] - cam.x, sp.at[2] - cam.z);
      if (dist > SPARK_RANGE || (sp.set === 0 ? found : sp.set === 1 ? taken : read).includes(sp.id)) continue;
      const near = Math.min(1, (SPARK_RANGE - dist) / 2);
      // um fuso de papel em pé, do tamanho de gente ao longe: losango do tamanho de uma letra não chamava ninguém
      const half = Math.max(SPARK_TALL.min, SPARK_TALL.k * dist) * near;
      const wide = Math.max(SPARK_R, SPARK_K * dist) * near * (1 + 0.25 * Math.sin(t * 3 + sp.id));
      d.position.set(sp.at[0], sp.at[1] + half + 0.08 * Math.sin(t * 2 + sp.id), sp.at[2]);
      d.scale.set(wide, half, wide);
      d.rotation.set(sparkFlipped(t, sp.id) ? Math.PI : 0, t * 0.9, 0);
      d.updateMatrix();
      this.glints.setMatrixAt(n++, d.matrix);
    }
    d.rotation.set(0, 0, 0);
    this.glints.count = n;
    this.glints.visible = n > 0;
    this.glints.instanceMatrix.needsUpdate = n > 0;
  }
}
