/**
 * Marca de batedor e laço de caçador: os dois miúdos que pagam INFORMAÇÃO (nenhum dá ouro, frasco ou virote).
 *  - a marca revela o lugar ou achado ainda não descoberto mais perto dela (`?` com o rumo certo, no mapa e na bússola);
 *  - o laço marca no mapa a matilha ou toca de lobo mais perto (`%`), pelo resto do jogo.
 * Puro: muda `story` e devolve os avisos; quem desenha lê `scoutedPoints`.
 */
import { cardinalOf } from "../hud";
import { finds } from "../world/finds";
import { PLACES, type PlaceId } from "../world/layout";
import { WAYMARKS } from "../world/sites";
import type { Story, StoryEvent } from "./story";

/** Até onde (m) a marca procura um lugar ou achado, e o marco não lido que ela aponta quando tudo por perto já é conhecido. */
export const SCOUT_RADIUS = 150;
export const SCOUT_MARK_RADIUS = 300;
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
  mark: (dir: string): string => `Um pano rasgado preso no tripé, puxado ${dir}. Por ali o batedor deixou outra inscrição, no seu mapa e na bússola.`,
  none: "O pano está lavado e as pedras, soltas: o batedor não deixou mais nada por aqui.",
} as const;
export const SNARE_TEXT = {
  marked: (dir: string): string => `Pelos presos na corda e pegadas fundas ${dir}: tem matilha lá. Marcada no seu mapa com ${DANGER_GLYPH}.`,
  known: "As pegadas em volta do laço levam pra onde você já sabe: a matilha mais perto já está no seu mapa.",
  empty: "O laço está vazio há muito tempo: nenhum bicho passou por aqui.",
} as const;

/** Conta a linha no diário e no aviso. */
function tell(story: Story, kind: "marca" | "laco", text: string): StoryEvent[] {
  story.scoutLog.push({ kind, text });
  return [toast(text)];
}

/**
 * Ler uma marca em `from`: revela UM ponto, o mais perto. Primeiro lugar ou achado por descobrir até `SCOUT_RADIUS`;
 * se não há, o marco não lido mais perto (até `SCOUT_MARK_RADIUS`); se nem isso, só diz que não sobrou nada.
 */
export function scoutReveal(story: Story, known: ScoutKnown, from: Pt): StoryEvent[] {
  type Cand = { kind: "place" | "find"; id: string; x: number; z: number; d: number };
  const cands: Cand[] = [];
  for (const p of PLACES) {
    if (p.discover <= 0 || known.discovered.includes(p.id) || story.scoutPlaces.includes(p.id)) continue;
    cands.push({ kind: "place", id: p.id, x: p.x, z: p.z, d: away(from, p) });
  }
  for (const f of finds()) {
    if (known.found.includes(f.id) || story.scoutFinds.includes(f.id)) continue;
    cands.push({ kind: "find", id: String(f.id), x: f.x, z: f.z, d: away(from, f) });
  }
  const best = cands.filter((c) => c.d <= SCOUT_RADIUS).sort((a, b) => a.d - b.d)[0];
  const dirTo = (to: Pt): string => `pro ${cardinalOf(to.x - from.x, to.z - from.z)}`;
  if (best) {
    if (best.kind === "place") story.scoutPlaces.push(best.id);
    else story.scoutFinds.push(Number(best.id));
    return tell(story, "marca", SCOUT_TEXT[best.kind](dirTo(best)));
  }
  let mark = -1;
  let markD = SCOUT_MARK_RADIUS;
  WAYMARKS.forEach((m, i) => {
    const d = away(from, m);
    if (known.marksRead.includes(i) || story.scoutMarks.includes(i) || d > markD) return;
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
