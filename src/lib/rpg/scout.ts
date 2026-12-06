/**
 * Marca de batedor, laço de caçador e ossada de alce: os três miúdos que pagam INFORMAÇÃO (nenhum dá ouro, frasco ou virote).
 *  - a marca revela o lugar ou achado FORA DA VISTA mais perto dela (`?` com o rumo certo, no mapa e na bússola);
 *  - a ossada faz o mesmo pelo focinho do crânio: o mais perto entre `BONE_MIN` e `BONE_MAX` m, com o ponto cardeal no texto;
 *  - o laço marca no mapa a matilha ou toca de lobo mais perto (`%`), pelo resto do jogo.
 * Puro: muda `story` e devolve os avisos; quem desenha lê `scoutedPoints`.
 */
import { cardinalOf } from "../hud";
import { finds } from "../world/finds";
import { PLACES, type PlaceId } from "../world/layout";
import { WAYMARKS } from "../world/sites";
import type { ScoutKind, Story, StoryEvent } from "./story";

/** Até onde (m) a marca procura um lugar ou achado, e o marco não lido que ela aponta quando tudo por perto já é conhecido. */
export const SCOUT_RADIUS = 150;
export const SCOUT_MARK_RADIUS = 300;
/** Se nada fora da vista cabe em `SCOUT_RADIUS`, a busca cresce até aqui (m). */
export const SCOUT_FAR_RADIUS = 320;
/**
 * O que a marca revela tem de estar fora da vista de quem a lê: o ponto a mais de `SCOUT_MIN_DIST` m dela (o que se
 * enxerga do poste já não é informação) e, se é um lugar, a borda de descoberta dele a mais de `SCOUT_MIN_EDGE` m (um
 * lugar que se descobre a poucos passos da marca se descobriria sozinho).
 */
export const SCOUT_MIN_DIST = 70;
export const SCOUT_MIN_EDGE = 20;
/** A ossada de alce aponta o achado ou lugar por descobrir mais perto dentro desta faixa (m): nem o que já se vê dali, nem o que está longe demais pra uma ossada saber. */
export const BONE_MIN = 40;
export const BONE_MAX = 150;
/** Até onde (m) o laço sente uma matilha ou toca. */
export const SNARE_RADIUS = 200;
/** O sinal da matilha no mapa (um glifo que o mapa não usa pra mais nada). */
export const DANGER_GLYPH = "%";

type Pt = { x: number; z: number };
const away = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);
const toast = (text: string): StoryEvent => ({ type: "toast", text });

/** O que o besteiro já conhece (pra marca não revelar o que ele já tem). */
export type ScoutKnown = { discovered: readonly PlaceId[]; found: readonly number[]; marksRead: readonly number[] };

/** Um ponto revelado, ainda por descobrir. */
export type Scouted = { kind: "place" | "find" | "mark"; id: string; x: number; z: number };

/** Os textos (sem travessão, no tom do jogo): `dir` é "pro norte", "pro sudeste"… */
export const SCOUT_TEXT = {
  place: (dir: string): string => `Três tiras de pano, a do meio apontando ${dir}. Tem lugar lá, e a bússola agora o mostra.`,
  find: (dir: string): string => `Uma pedra sobre a outra, e o dedo do batedor riscado ${dir}. Tem coisa escondida lá, no seu mapa e na bússola.`,
  mark: (dir: string): string => `Um pano rasgado preso na trave, puxado ${dir}. Por ali o batedor deixou outra inscrição, no seu mapa e na bússola.`,
  none: "O pano está lavado e as pedras, soltas: o batedor não deixou mais nada por aqui.",
} as const;
export const BONE_TEXT = {
  place: (dir: string): string => `O focinho do crânio aponta ${dir}. Tem lugar lá, e a bússola agora o mostra.`,
  find: (dir: string): string => `O focinho do crânio aponta ${dir}. Tem coisa escondida lá, no seu mapa e na bússola.`,
  none: "O focinho do crânio aponta pra onde você já esteve: a menos de 150 m não sobrou nada por descobrir.",
} as const;
export const SNARE_TEXT = {
  marked: (dir: string): string => `Pelos presos na corda e pegadas fundas ${dir}: tem matilha lá. Marcada no seu mapa com ${DANGER_GLYPH}.`,
  known: "As pegadas em volta do laço levam pra onde você já sabe: a matilha mais perto já está no seu mapa.",
  empty: "O laço está vazio há muito tempo: nenhum bicho passou por aqui.",
} as const;

/** Conta a linha no diário e no aviso. */
function tell(story: Story, kind: ScoutKind, text: string): StoryEvent[] {
  story.scoutLog.push({ kind, text });
  return [toast(text)];
}

type Cand = { kind: "place" | "find"; id: string; x: number; z: number; d: number };

/**
 * Os lugares e achados por descobrir (que o besteiro não conhece nem uma marca ou ossada já revelou) a mais de `minDist` m de
 * `from` e, num lugar, com a borda de descoberta a mais de `SCOUT_MIN_EDGE` m, do mais perto ao mais longe.
 */
function unknownPoints(story: Story, known: ScoutKnown, from: Pt, minDist: number): Cand[] {
  const cands: Cand[] = [];
  for (const p of PLACES) {
    if (p.discover <= 0 || known.discovered.includes(p.id) || story.scoutPlaces.includes(p.id)) continue;
    const d = away(from, p);
    if (d > minDist && d - p.discover > SCOUT_MIN_EDGE) cands.push({ kind: "place", id: p.id, x: p.x, z: p.z, d });
  }
  for (const f of finds()) {
    if (known.found.includes(f.id) || story.scoutFinds.includes(f.id)) continue;
    const d = away(from, f);
    if (d > minDist) cands.push({ kind: "find", id: String(f.id), x: f.x, z: f.z, d });
  }
  return cands.sort((a, b) => a.d - b.d);
}

/** Guarda o ponto revelado na história (o mapa e a bússola desenham o `?`). */
function keep(story: Story, c: Cand): void {
  if (c.kind === "place") story.scoutPlaces.push(c.id);
  else story.scoutFinds.push(Number(c.id));
}

/**
 * Ler uma marca em `from`: revela UM ponto, o mais perto DENTRE OS QUE ESTÃO FORA DA VISTA (a mais de `SCOUT_MIN_DIST` m e,
 * num lugar, com a borda de descoberta a mais de `SCOUT_MIN_EDGE` m). Procura até `SCOUT_RADIUS`; se não há, o raio cresce
 * até `SCOUT_FAR_RADIUS`; se ainda assim não há, o marco não lido mais perto (também fora da vista, até
 * `SCOUT_MARK_RADIUS`); se nem isso, só diz que não sobrou nada.
 */
export function scoutReveal(story: Story, known: ScoutKnown, from: Pt): StoryEvent[] {
  const byDist = unknownPoints(story, known, from, SCOUT_MIN_DIST);
  const best = byDist.find((c) => c.d <= SCOUT_RADIUS) ?? byDist.find((c) => c.d <= SCOUT_FAR_RADIUS);
  const dirTo = (to: Pt): string => `pro ${cardinalOf(to.x - from.x, to.z - from.z)}`;
  if (best) {
    keep(story, best);
    return tell(story, "marca", SCOUT_TEXT[best.kind](dirTo(best)));
  }
  let mark = -1;
  let markD = SCOUT_MARK_RADIUS;
  WAYMARKS.forEach((m, i) => {
    const d = away(from, m);
    if (known.marksRead.includes(i) || story.scoutMarks.includes(i) || d > markD || d <= SCOUT_MIN_DIST) return;
    mark = i;
    markD = d;
  });
  if (mark >= 0) {
    story.scoutMarks.push(mark);
    return tell(story, "marca", SCOUT_TEXT.mark(dirTo(WAYMARKS[mark])));
  }
  return tell(story, "marca", SCOUT_TEXT.none);
}

/**
 * Examinar uma ossada em `from`: revela o achado ou lugar por descobrir mais perto entre `BONE_MIN` e `BONE_MAX` m, com o ponto
 * cardeal do rumo no texto (o focinho do crânio). Só vale o que a marca valeria: nada que já se conheça. Sem nada na faixa, diz que não sobrou.
 */
export function boneReveal(story: Story, known: ScoutKnown, from: Pt): StoryEvent[] {
  const best = unknownPoints(story, known, from, BONE_MIN).find((c) => c.d <= BONE_MAX);
  if (!best) return tell(story, "ossada", BONE_TEXT.none);
  keep(story, best);
  return tell(story, "ossada", BONE_TEXT[best.kind](`pro ${cardinalOf(best.x - from.x, best.z - from.z)}`));
}

/**
 * Examinar um laço em `from`: marca a matilha ou toca de lobo mais perto (de `dens`) que o mapa ainda não mostra, até
 * `SNARE_RADIUS`. Sem nenhuma por perto, o laço está vazio; se a mais perto já estava marcada, só repete.
 */
export function snareMark(story: Story, from: Pt, dens: readonly Pt[]): StoryEvent[] {
  const near = dens.filter((d) => away(from, d) <= SNARE_RADIUS).sort((a, b) => away(from, a) - away(from, b));
  if (near.length === 0) return tell(story, "laco", SNARE_TEXT.empty);
  const fresh = near.find((d) => !story.dangers.some((k) => k.x === d.x && k.z === d.z));
  if (!fresh) return tell(story, "laco", SNARE_TEXT.known);
  story.dangers.push({ x: fresh.x, z: fresh.z });
  return tell(story, "laco", SNARE_TEXT.marked(`pro ${cardinalOf(fresh.x - from.x, fresh.z - from.z)}`));
}

/** Os pontos que marcas revelaram e o besteiro ainda não descobriu, achou nem leu: o mapa e a bússola desenham um `?` em cada. */
export function scoutedPoints(story: Pick<Story, "scoutPlaces" | "scoutFinds" | "scoutMarks">, known: ScoutKnown): Scouted[] {
  const out: Scouted[] = [];
  for (const id of story.scoutPlaces) {
    const p = PLACES.find((q) => q.id === id);
    if (p && !known.discovered.includes(p.id)) out.push({ kind: "place", id, x: p.x, z: p.z });
  }
  const list = finds();
  for (const id of story.scoutFinds) {
    const f = list.find((q) => q.id === id);
    if (f && !known.found.includes(id)) out.push({ kind: "find", id: String(id), x: f.x, z: f.z });
  }
  for (const i of story.scoutMarks) {
    const m = WAYMARKS[i];
    if (m && !known.marksRead.includes(i)) out.push({ kind: "mark", id: String(i), x: m.x, z: m.z });
  }
  return out;
}
