import { ColliderGrid, type Shape } from "./collide";
import { FIND_CLEAR, finds } from "./finds";
import { matas, mataShapes, MATA_SIGN } from "./matas";
import { MINOR_BODY, MINOR_PERMANENT, minors } from "./minor";
import { ringShapes } from "./peakRing";
import { allSites, type Site } from "./sites";
import { RULES, scatterKind } from "./scatter";
import type { Prop, PropKind } from "./types";

/** Lado do pedaço de mundo que o desenho liga e desliga junto. */
export const CHUNK = 32;
export const chunkKey = (cx: number, cz: number): number => (cx + 512) * 1024 + (cz + 512);

export type World = {
  sites: Site[];
  props: Prop[];
  /** Plantas e pedras por pedaço de CHUNK × CHUNK metros. */
  chunks: Map<number, Prop[]>;
  colliders: ColliderGrid;
};

/** Quanto do corpo de cada tipo de planta/pedra bloqueia (raio no chão por escala); 0: atravessa. */
export const PROP_BLOCK: Record<PropKind, number> = {
  pine: 0.38,
  pineTall: 0.34,
  birch: 0.26,
  deadTree: 0.3,
  rock: 0.42,
  boulder: 1.35,
  bush: 0,
  fern: 0,
  log: 0, // caixa, à parte
  stump: 0.32,
  grass: 0,
  flowers: 0,
  reeds: 0,
};

/** Formas de colisão de uma construção (vazio: dá pra atravessar). */
export function siteShapes(s: Site): Shape[] {
  const box = (hw: number, hd: number, ox = 0, oz = 0): Shape => {
    const c = Math.cos(s.rot);
    const sn = Math.sin(s.rot);
    return { kind: "box", x: s.x + ox * c + oz * sn, z: s.z - ox * sn + oz * c, hw, hd, rot: s.rot };
  };
  const circle = (r: number): Shape => ({ kind: "circle", x: s.x, z: s.z, r });
  switch (s.kind) {
    case "bridge":
    case "dock":
      return [];
    case "gate":
      return [box(1.4, s.d / 2, -s.w / 2 + 1.4), box(1.4, s.d / 2, s.w / 2 - 1.4)];
    case "campfire":
      return [circle(0.6)];
    case "signpost":
      return [circle(0.18)];
    case "brazier":
      return [circle(0.35)];
    case "well":
    case "tower":
    case "ruinTower":
      return [circle(s.w / 2)];
    case "barrow":
      // o monte, sem a boca da passagem na frente
      return [box(s.w / 2, s.d / 2 - 2.5, 0, -2.5)];
    case "grave":
      // só a lápide (na cabeceira, atrás) barra; o montinho de terra se pisa
      return [box(0.45, 0.25, 0, -s.d / 2 + 0.45)];
    case "cairn":
      return [circle(s.w / 2 * 0.85)];
    case "gallows":
    case "banner":
      // só o poste (na ponta -x do modelo) barra; o braço e o pano ficam no alto
      return [box(0.3, 0.3, -s.w / 2 + (s.kind === "gallows" ? 0.55 : 0.2), 0)];
    case "beacon":
      return [circle(0.45)];
    case "herb":
    case "bones":
      // peças baixas de miúdo: se pisam
      return [];
    case "den":
      return [circle(0.8)];
    case "hides":
      return [box(s.w / 2, 0.4)];
    case "rails":
      // os trilhos são baixos e se pisam; só o vagonete (na ponta de +z) barra
      return [box(0.7, 0.95, 0, s.d / 2 - 2.5)];
    default:
      return [box(s.w / 2, s.d / 2)];
  }
}

let cache: World | null = null;

/** Brumafria inteira: construções, mato e colisão. Sempre o mesmo mundo; calculado uma vez. */
export function world(): World {
  if (cache) return cache;
  const sites = allSites();
  const colliders = new ColliderGrid();
  // onde tem construção não nasce mato
  const keep = new ColliderGrid();
  for (const s of sites) {
    for (const sh of siteShapes(s)) colliders.add(sh);
    keep.add({ kind: "circle", x: s.x, z: s.z, r: Math.hypot(s.w, s.d) / 2 + 1 });
    if (s.kind === "bridge" || s.kind === "dock") {
      colliders.floors.push({ x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.rot, top: s.y + s.h });
    }
  }
  // a borda do cume: os menires em volta da arena colidem como pedra (no duelo o besteiro não chega neles: a regra o segura no raio)
  for (const sh of ringShapes()) colliders.add(sh);
  // coisas de mata (raiz tombada, roda de cogumelos, canoa, carvoaria): barram o passo e limpam a mata em volta
  for (const m of matas()) {
    for (const sh of mataShapes(m)) colliders.add(sh);
    keep.add({ kind: "circle", x: m.x, z: m.z, r: MATA_SIGN[m.kind].clear });
  }
  // o corpo dos miúdos que são a coisa (jirau, árvore oca): barra e limpa
  for (const m of minors()) {
    const r = MINOR_BODY[m.kind];
    if (r !== undefined) colliders.add({ kind: "circle", x: m.x, z: m.z, r });
    if (MINOR_PERMANENT.has(m.kind)) keep.add({ kind: "circle", x: m.x, z: m.z, r: 3.4 });
  }
  // clareira em volta de cada achado (a mata sorteada não nasce sobre as peças nem esconde o baú)
  for (const f of finds()) keep.add({ kind: "circle", x: f.x, z: f.z, r: FIND_CLEAR });
  const keepout = (x: number, z: number, r: number) => keep.blocked(x, z, r);

  const props: Prop[] = [];
  RULES.forEach((rule, i) => props.push(...scatterKind(rule, 1000 + i * 37, keepout)));

  const chunks = new Map<number, Prop[]>();
  for (const p of props) {
    const k = chunkKey(Math.floor(p.x / CHUNK), Math.floor(p.z / CHUNK));
    let list = chunks.get(k);
    if (!list) chunks.set(k, (list = []));
    list.push(p);
    const r = PROP_BLOCK[p.kind] * p.s;
    if (r > 0) colliders.add({ kind: "circle", x: p.x, z: p.z, r });
    else if (p.kind === "log") colliders.add({ kind: "box", x: p.x, z: p.z, hw: 2 * p.s, hd: 0.3 * p.s, rot: p.rot });
  }
  cache = { sites, props, chunks, colliders };
  return cache;
}
