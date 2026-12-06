/**
 * O que rendem os marcos de beira de vale (inscrição) e os miúdos (achados pequenos). Pouco, de propósito:
 * é o que paga o caminho entre os achados grandes. Puro: muda `story` e `stats` e devolve o que contar.
 */
import type { Stats } from "../upgrades";
import type { Minor } from "../world/minor";
import { addNote, gainXp, grantGold, grantItem, NOTES_TITLE, type Story, type StoryEvent } from "./story";

/** Virotes da aljava esquecida (cabe o que couber; aljava cheia vira um pouco de XP). */
export const ALJAVA_BOLTS = 6;
/** Ouro do alforje do viajante. */
export const ALFORJE_GOLD = 3;
/** Quantas ervas de frasco fazem um frasco: o sumo de uma só não enche nada (e `economy.test.ts` conta esses frascos). */
export const ERVAS_PER_FLASK = 3;
/** Experiência: aljava cheia, erva, pedra riscada (além da nota), toca e marco lido. */
export const ALJAVA_XP = 2;
export const ERVA_XP = 2;
export const PEDRA_XP = 3;
export const TOCA_XP = 5;
export const MARCO_XP = 8;
/** O prêmio de quem lê todos os marcos: o frasco máximo sobe (e o novo já vem cheio). */
export const MARCOS_FLASKS = 1;

const toast = (text: string): StoryEvent => ({ type: "toast", text });

/** Id da nota de uma pedra riscada: a ordem dela entre as pedras (`pedra.0`, `pedra.1`…). */
export const pedraNoteId = (m: Minor, all: readonly Minor[]): string => `pedra.${all.filter((o) => o.kind === "pedra" && o.id < m.id).length}`;

/**
 * Aplica o prêmio de um miúdo. `all` é `minors()` (a ordem da pedra sai dele) e `taken` os ids já pegos,
 * este incluso (a erva conta pelas que já colheu: a cada `ERVAS_PER_FLASK`, um frasco).
 */
export function minorReward(story: Story, m: Minor, all: readonly Minor[], taken: readonly number[] = [m.id]): StoryEvent[] {
  const ev: StoryEvent[] = [];
  switch (m.kind) {
    case "aljava": {
      const room = story.maxBolts - story.items.virote;
      if (room > 0) {
        grantItem(story, ev, "virote", Math.min(ALJAVA_BOLTS, room));
        ev.push(toast("uma aljava esquecida, com virotes secos."));
      } else {
        gainXp(story, ev, ALJAVA_XP);
        ev.push(toast("uma aljava esquecida. A sua já está cheia: você só aprende com o couro."));
      }
      break;
    }
    case "erva": {
      gainXp(story, ev, ERVA_XP);
      const have = taken.filter((id) => all[id]?.kind === "erva").length;
      const left = ERVAS_PER_FLASK - (have % ERVAS_PER_FLASK);
      if (left < ERVAS_PER_FLASK) {
        ev.push(toast(`erva de frasco: ${left === 1 ? "mais uma" : `mais ${left}`} e dá um frasco.`));
      } else if (story.items.pocao < story.maxFlasks) {
        grantItem(story, ev, "pocao", 1);
        ev.push(toast("erva de frasco: o sumo das três enche um frasco vazio."));
      } else {
        ev.push(toast("erva de frasco: o sumo das três, mas seus frascos já estão cheios."));
      }
      break;
    }
    case "alforje":
      grantGold(story, ev, ALFORJE_GOLD);
      ev.push(toast("o alforje do viajante, ainda com um troco."));
      break;
    case "pedra": {
      const id = pedraNoteId(m, all);
      if (addNote(story, id)) ev.push(toast(`riscos na pedra. Nota no diário: ${NOTES_TITLE(id)}.`));
      gainXp(story, ev, PEDRA_XP);
      break;
    }
    case "toca":
      gainXp(story, ev, TOCA_XP);
      ev.push(toast("uma toca vazia, ainda morna. Você anota por onde o bicho passa."));
      break;
  }
  return ev;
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
