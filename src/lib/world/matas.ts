/**
 * Coisas de mata (rodada 14): objetos fixos que só se VEEM, postos no miolo da mata pra que de nenhum ponto dela se ande
 * muito sem achar um sinal que não seja a trilha. Quatro, de silhuetas bem diferentes em 1 bit (a 12 m, o limite da mata densa):
 *  - raiz: árvore tombada com a raiz em pé (uma roda de 3,6 m com raízes) e cogumelos de prateleira no tronco;
 *  - roda: círculo de cogumelos gigantes, de chapéu claro;
 *  - canoa: canoa virada sobre dois cavaletes, com as tábuas claras;
 *  - carvao: carvoaria abandonada, o monte escuro com as achas claras encostadas e a chaminé.
 * Não têm interação nem miúdo (por isso não pedem trilha de borda): contam como sinal fixo da medida (`density.ts`) e barram o
 * passo (`world.ts`). Os usáveis de mata (jirau, árvore oca, ossada) são miúdos, em `minor.ts`. Puro: o desenho mora em
 * `render/world/matas.ts`. Posições geradas por `tools/miudos.ts --mata 18t,40`; `matas.test.ts` confere que seguem em chão seco,
 * alcançável e livre.
 */
import { hash2 } from "./noise";
import type { Shape } from "./collide";
import type { Sign } from "./signReach";

export type MataKind = "raiz" | "roda" | "canoa" | "carvao";

export type Mata = {
  id: number;
  kind: MataKind;
  x: number;
  z: number;
  /** giro em y (rad), fixo pelo id (a canoa: o que a põe de lado pro `look`) */
  yaw: number;
  /** só na canoa: o rumo do olhar (graus, atan2(z, x)) de quem a vê de lado, com campo aberto atrás dela */
  look?: number;
};

/** De onde se olha a canoa (m antes dela, no rumo do `look`) e quanto o chão dali pode diferir do dela (m): mais que isso e ela cai fora do quadro. */
export const CANOA_VIEW = 8;
export const CANOA_VIEW_DY = 1;

/** Alcance de leitura (m): o mesmo dos miúdos, o limite da mata densa. */
export const MATA_READ = 12;

/** Topo (m) e meia-extensão de cada uma (m: o raio da clareira em volta, que o espalhador deixa sem árvore). */
export const MATA_SIGN: Readonly<Record<MataKind, { top: number; clear: number }>> = {
  raiz: { top: 3.7, clear: 4.6 },
  roda: { top: 2.8, clear: 4.6 },
  canoa: { top: 2.1, clear: 3.6 },
  carvao: { top: 2.8, clear: 3.8 },
};

/** Tipo, x, z e, só na canoa, o rumo do olhar (graus, atan2(z, x)) de quem a vê de lado: a ponta de cada lado é o que a diz canoa. */
const DATA: readonly (readonly [MataKind, number, number] | readonly [MataKind, number, number, number])[] = [
  ["raiz", -268, 188],
  ["roda", -260, 166],
  ["carvao", -218, -130],
  ["raiz", -210, -240],
  ["roda", -196, -254],
  ["canoa", -195, -63, 195],
  ["canoa", -199, 15, 195],
  ["carvao", -156, -130],
  ["raiz", -138, -112],
  ["roda", -126, -206],
  ["carvao", -106, -100],
  ["raiz", -82, -212],
  ["roda", -66, -60],
  ["canoa", -20, -4, 345],
  ["canoa", 13, 59, 225],
  ["carvao", -50, -204],
  ["raiz", -48, -226],
  ["canoa", -25, 99, 30],
  ["roda", -36, -250],
  ["carvao", -30, -154],
  ["raiz", 34, -190],
  ["roda", 48, -170],
  ["carvao", 62, 262],
  ["carvao", 104, -270],
  ["canoa", 159, 109, 195],
  ["canoa", 72, 244, 150],
  ["roda", 134, -10],
  ["carvao", 144, -90],
  ["raiz", 154, -282],
  ["roda", 160, -56],
  ["carvao", 164, -26],
  ["canoa", 228, 128, 345],
  ["raiz", 210, -246],
  ["carvao", 214, -44],
  ["roda", 214, 0],
  ["raiz", 224, -100],
  ["roda", 232, -18],
  ["carvao", 250, -106],
  ["raiz", 250, 166],
  ["roda", 250, 226],
  // rodada 18: as canoas 5, 6, 14, 17 e 24 mudaram de lugar (mesmo índice, nenhum id muda) pra um chão que fica a ±1 m do chão de
  // quem as olha a `CANOA_VIEW` m; antes ele ficava 1,6 a 4,5 m abaixo da canoa e ela caía no alto do quadro
  // rodada 16: as canoas saíram do miolo da mata pra borda (tinta sobre tronco não lia) e abriram dois pontos cegos
  // nos lugares antigos; fica ali uma peça que lê DENTRO da mata. No fim da lista, pra nenhum id mudar
  ["raiz", -158, -62],
  ["carvao", 118, 260],
];

let cache: Mata[] | null = null;

/**
 * Rumo (rad) que põe o casco da canoa de lado pra quem a olha andando no rumo `bearing` (graus, atan2(z, x): de onde vem o
 * olhar até a canoa): o x local do casco, (cos yaw, -sen yaw), fica perpendicular a ele. As duas pontas erguidas só aparecem de lado.
 */
export function broadsideYaw(bearingDeg: number): number {
  const a = (bearingDeg * Math.PI) / 180;
  return Math.atan2(-Math.cos(a), -Math.sin(a));
}

/** As coisas de mata, sempre as mesmas e na mesma ordem (o `id` é o índice). */
export function matas(): Mata[] {
  if (cache) return cache;
  cache = DATA.map(([kind, x, z, look], id) => ({ id, kind, x, z, yaw: look === undefined ? hash2(id, 3, 77) * Math.PI * 2 : broadsideYaw(look), ...(look === undefined ? {} : { look }) }));
  return cache;
}

/** O ponto do plano local (u ao longo do x local, w ao longo do z local) no mundo: mesma convenção do `ry` do desenho. */
export function mataPoint(m: Mata, u: number, w: number): { x: number; z: number } {
  const c = Math.cos(m.yaw);
  const s = Math.sin(m.yaw);
  return { x: m.x + u * c + w * s, z: m.z - u * s + w * c };
}

/** Quantos cogumelos tem a roda e a que raio (m) do centro. */
export const RODA_N = 8;
export const RODA_R = 3;
/** A raiz em pé fica a -2,7 m do centro e o tronco corre até +2,7 m (ao longo do x local). */
export const RAIZ_AT = -2.7;

/** O que barra o passo (vazio: nada). */
export function mataShapes(m: Mata): Shape[] {
  switch (m.kind) {
    case "raiz": {
      const root = mataPoint(m, RAIZ_AT, 0);
      const log = mataPoint(m, 0.6, 0);
      return [
        { kind: "circle", x: root.x, z: root.z, r: 1.1 },
        { kind: "box", x: log.x, z: log.z, hw: 2.5, hd: 0.5, rot: m.yaw },
      ];
    }
    case "roda":
      return Array.from({ length: RODA_N }, (_, k): Shape => {
        const a = (k / RODA_N) * Math.PI * 2;
        const p = mataPoint(m, Math.cos(a) * RODA_R, Math.sin(a) * RODA_R);
        return { kind: "circle", x: p.x, z: p.z, r: 0.3 };
      });
    case "canoa":
      return [{ kind: "box", x: m.x, z: m.z, hw: 2.4, hd: 0.55, rot: m.yaw }];
    case "carvao":
      return [{ kind: "circle", x: m.x, z: m.z, r: 1.9 }];
  }
}

/** A coisa como sinal fixo da medida do que se vê. */
export function mataSign(m: Mata): Sign {
  return { x: m.x, z: m.z, type: "mata", top: MATA_SIGN[m.kind].top, range: MATA_READ };
}
