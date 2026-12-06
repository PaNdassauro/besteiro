/**
 * O que rendem os marcos de beira de vale (inscrição) e os miúdos (achados pequenos). Pouco, de propósito:
 * é o que paga o caminho entre os achados grandes, e cada um tem texto próprio e uma consequência de regra
 * (virote, frasco, ouro, cura, lobo, pista no mapa ou XP). Puro: muda `story` e `stats` e devolve o que contar;
 * o que mexe fora da história (curar, acordar lobos) volta em `effect`, pra `overworld.ts` aplicar.
 */
import type { Stats } from "../upgrades";
import { finds } from "../world/finds";
import type { Minor } from "../world/minor";
import { hash2 } from "../world/noise";
import { WAYMARKS } from "../world/sites";
import { PEDRA_NOTES } from "./lore";
import { ALFORJE_NOTES, ALJAVA_NOTES, ERVA_TEXTS, ESCONDERIJO_NOTES, TOCA_TEXTS, type TocaOutcome } from "./minorLore";
import { addNote, gainXp, grantGold, grantItem, hearHint, NOTES_TITLE, type Story, type StoryEvent } from "./story";

/** Virotes da aljava esquecida (cabe o que couber; aljava cheia vira um pouco de XP). Poucos: munição é recurso. */
export const ALJAVA_BOLTS = 2;
/** Quantas ervas de frasco fazem um frasco: o sumo de uma só não enche nada (e `economy.test.ts` conta esses frascos). */
export const ERVAS_PER_FLASK = 3;
/** Ouro: pele de bicho que fugiu da toca (ou a carne, se a vida já está cheia) e o troco do esconderijo. */
export const FUGA_GOLD = 2;
export const ESCONDERIJO_GOLD = 3;
/** Vida que a carne de uma toca devolve. */
export const CARNE_HEAL = 15;
/** Experiência: aljava cheia, alforje, erva, pedra riscada (além da nota), ninho e marco lido. */
export const ALJAVA_XP = 2;
export const ALFORJE_XP = 4;
export const ERVA_XP = 2;
export const PEDRA_XP = 3;
export const NINHO_XP = 6;
export const MARCO_XP = 8;
/** O prêmio de quem lê todos os marcos: o frasco máximo sobe (e o novo já vem cheio). */
export const MARCOS_FLASKS = 1;

const toast = (text: string): StoryEvent => ({ type: "toast", text });

/** Quem sabe o que o miúdo precisa: achados e marcos que o besteiro já resolveu, e a vida dele agora. */
export type MinorCtx = { found: readonly number[]; marksRead: readonly number[]; hp: number; maxHp: number };

/** O que sobra pra quem chama aplicar fora da história. */
export type MinorEffect = { type: "heal"; hp: number } | { type: "wolves"; n: number };

/** Desfecho de uma toca, fixo pelo id (sorteio por hash, sem `Math.random`). */
export function tocaOutcome(m: Minor): TocaOutcome {
  const r = hash2(m.id, 7, 33);
  return r < 0.3 ? "fuga" : r < 0.55 ? "lobos" : r < 0.75 ? "esconderijo" : "ninho";
}

/** A ordem do miúdo entre os que têm a mesma chave (o tipo, ou o desfecho da toca). */
function ordinal(m: Minor, all: readonly Minor[]): number {
  const key = (q: Minor): string => (q.kind === "toca" ? `toca.${tocaOutcome(q)}` : q.kind);
  return all.filter((o) => key(o) === key(m) && o.id < m.id).length;
}

/** Id da nota de uma pedra riscada: a ordem dela entre as pedras (`pedra.0`, `pedra.1`…). */
export const pedraNoteId = (m: Minor, all: readonly Minor[]): string => `pedra.${ordinal(m, all)}`;

/** O texto próprio de um miúdo (nota ou aviso). null se o tipo não tem texto pra ele (a medida "com nome" não o conta). */
export function minorText(m: Minor, all: readonly Minor[]): string | null {
  const i = ordinal(m, all);
  switch (m.kind) {
    case "aljava":
      return ALJAVA_NOTES[i]?.text ?? null;
    case "alforje":
      return ALFORJE_NOTES[i]?.text ?? null;
    case "pedra":
      return PEDRA_NOTES[i]?.text ?? null;
    case "erva":
      return ERVA_TEXTS[i] ?? null;
    case "toca": {
      const o = tocaOutcome(m);
      return o === "esconderijo" ? (ESCONDERIJO_NOTES[i]?.text ?? null) : (TOCA_TEXTS[o][i] ?? null);
    }
  }
}

/**
 * Marca no mapa o achado ou o marco ainda não resolvido mais perto de `from` (cova inclusa: é um achado).
 * Devolve o que marcou, ou null se não há mais nada a apontar.
 */
export function pointToNearest(story: Story, found: readonly number[], marksRead: readonly number[], from: { x: number; z: number }): "achado" | "marco" | null {
  type Cand = { d: number; kind: "achado" | "marco"; id: number };
  const cands: Cand[] = [
    ...finds()
      .filter((f) => !found.includes(f.id) && !story.heardHints.includes(f.id))
      .map((f): Cand => ({ d: Math.hypot(f.x - from.x, f.z - from.z), kind: "achado", id: f.id })),
    ...WAYMARKS.flatMap((w, i): Cand[] =>
      marksRead.includes(i) || story.heardMarks.includes(i) ? [] : [{ d: Math.hypot(w.x - from.x, w.z - from.z), kind: "marco", id: i }],
    ),
  ];
  const best = cands.sort((a, b) => a.d - b.d)[0];
  if (!best) return null;
  if (best.kind === "achado") hearHint(story, best.id);
  else story.heardMarks.push(best.id);
  return best.kind;
}

/** Nota no diário (se nova) e o aviso com o título. */
function note(story: Story, id: string, ev: StoryEvent[], intro: string): void {
  if (addNote(story, id)) ev.push(toast(`${intro} Nota no diário: ${NOTES_TITLE(id)}.`));
}

/** O rabisco de mapa de um bilhete: marca o próximo achado ou marco, e conta o que fez. */
function point(story: Story, ctx: MinorCtx, m: Minor, ev: StoryEvent[]): void {
  const got = pointToNearest(story, ctx.found, ctx.marksRead, m);
  ev.push(toast(got === "achado" ? "no verso, um rabisco de mapa: um achado novo marcado no seu mapa." : got === "marco" ? "no verso, um rabisco de mapa: um marco novo marcado no seu mapa." : "no verso, um rabisco de mapa, mas você já conhece o que ele mostra."));
}

/**
 * Aplica o prêmio de um miúdo. `all` é `minors()` (a ordem dentro do tipo sai dele) e `ctx` o que o
 * bilhete e a carne precisam saber do besteiro.
 */
export function minorReward(story: Story, m: Minor, all: readonly Minor[], ctx: MinorCtx): { events: StoryEvent[]; effect: MinorEffect | null } {
  const ev: StoryEvent[] = [];
  const i = ordinal(m, all);
  let effect: MinorEffect | null = null;
  switch (m.kind) {
    case "aljava": {
      const id = `aljava.${i}`;
      const room = story.maxBolts - story.items.virote;
      if (room > 0) grantItem(story, ev, "virote", Math.min(ALJAVA_BOLTS, room));
      else gainXp(story, ev, ALJAVA_XP);
      note(story, id, ev, "uma aljava esquecida, com um bilhete.");
      point(story, ctx, m, ev);
      break;
    }
    case "erva": {
      gainXp(story, ev, ERVA_XP);
      ev.push(toast(ERVA_TEXTS[i] ?? "uma erva de frasco."));
      story.herbs += 1;
      if (story.herbs >= ERVAS_PER_FLASK && story.items.pocao < story.maxFlasks) {
        story.herbs -= ERVAS_PER_FLASK;
        grantItem(story, ev, "pocao", 1);
        ev.push(toast("o sumo de três ervas enche um frasco vazio."));
      } else if (story.herbs >= ERVAS_PER_FLASK) {
        ev.push(toast(`${story.herbs} ervas guardadas: o sumo espera um frasco vazio (a próxima erva colhida o espreme).`));
      } else {
        const left = ERVAS_PER_FLASK - story.herbs;
        ev.push(toast(`${story.herbs} de ${ERVAS_PER_FLASK} ervas guardadas: ${left === 1 ? "mais uma" : `mais ${left}`} e dá um frasco.`));
      }
      break;
    }
    case "alforje":
      note(story, `alforje.${i}`, ev, "o alforje de um viajante que não chegou.");
      gainXp(story, ev, ALFORJE_XP);
      point(story, ctx, m, ev);
      break;
    case "pedra": {
      const id = pedraNoteId(m, all);
      note(story, id, ev, "riscos na pedra.");
      gainXp(story, ev, PEDRA_XP);
      break;
    }
    case "toca": {
      const o = tocaOutcome(m);
      if (o === "fuga") {
        const carne = i % 2 === 1;
        ev.push(toast(TOCA_TEXTS.fuga[i] ?? "um bicho foge da toca."));
        if (carne && ctx.hp < ctx.maxHp) effect = { type: "heal", hp: CARNE_HEAL };
        else grantGold(story, ev, FUGA_GOLD);
      } else if (o === "lobos") {
        ev.push(toast(TOCA_TEXTS.lobos[i] ?? "lobo na toca."));
        effect = { type: "wolves", n: 1 + (i % 2) };
      } else if (o === "esconderijo") {
        note(story, `esconderijo.${i}`, ev, "um esconderijo de alguém.");
        grantGold(story, ev, ESCONDERIJO_GOLD);
        point(story, ctx, m, ev);
      } else {
        ev.push(toast(TOCA_TEXTS.ninho[i] ?? "um ninho."));
        gainXp(story, ev, NINHO_XP);
      }
      break;
    }
  }
  return { events: ev, effect };
}

/**
 * Ler a inscrição de um marco: a nota de lore (`marco.<i>`) e XP. `read` já inclui este marco; ao completar
 * os `total`, o frasco máximo sobe.
 */
export function marcoReward(story: Story, stats: Stats, index: number, read: readonly number[], total: number): StoryEvent[] {
  const ev: StoryEvent[] = [];
  const id = `marco.${index}`;
  addNote(story, id);
  gainXp(story, ev, MARCO_XP);
  ev.push(toast(`marco ${read.length} de ${total}: ${NOTES_TITLE(id)}.`));
  if (read.length >= total) {
    stats.maxFlasks += MARCOS_FLASKS;
    story.maxFlasks = stats.maxFlasks;
    grantItem(story, ev, "pocao", MARCOS_FLASKS);
    ev.push(toast(`todos os marcos lidos: +${MARCOS_FLASKS} frasco máximo.`));
  }
  return ev;
}
