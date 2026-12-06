/**
 * O que cada tipo de achado rende, além do ouro do baú: uma peça de lore, um mapa, um bônus
 * permanente ou um item. Puro: muda `story` e `stats` e devolve o que contar ao jogador.
 */
import type { Stats } from "../upgrades";
import type { Find, FindKind } from "../world/finds";
import { addNote, grantGold, grantItem, NOTES_TITLE, revealNearest, type Story, type StoryEvent } from "./story";

/** Fôlego máximo que cada mirante dá. */
export const MIRANTE_STAMINA = 5;
/** Crítico na cabeça que a faca do esconderijo soma. */
export const FACA_HEAD_MULT = 0.25;
/** Virotes do estojo do bote (se a aljava não comporta, vira ouro). */
export const BOTE_VIROTES = 10;
export const BOTE_OURO = 10;

const toast = (text: string): StoryEvent => ({ type: "toast", text });

/** Nota de lore do achado, se ainda não lida. */
function lore(story: Story, kind: string, find: Find, intro: string): StoryEvent[] {
  const id = `${kind}.${find.id}`;
  return addNote(story, id) ? [toast(`${intro} nota no diário: ${NOTES_TITLE(id)}.`)] : [];
}

/**
 * Aplica o prêmio do tipo de achado. `found` já inclui o achado de agora.
 * Cada tipo tem o seu: cova (lápide e moeda), eremita (mapa), carroça (página de diário), mirante
 * (fôlego), ruína (inscrição), bote (virotes), esconderijo (faca de crítico), altar (frascos cheios).
 */
export function findReward(story: Story, stats: Stats, find: Find, found: readonly number[]): StoryEvent[] {
  const ev: StoryEvent[] = [];
  const kind: FindKind = find.kind;
  switch (kind) {
    case "cova":
      ev.push(...lore(story, "cova", find, "a lápide ainda se lê:"));
      grantItem(story, ev, "moeda", 1);
      ev.push(toast("uma moeda antiga estava na cova."));
      break;
    case "eremita": {
      const got = revealNearest(story, found, find, 2, find.id);
      ev.push(toast(got.length > 0 ? `um mapa riscado a carvão: ${got.length === 1 ? "um lugar novo" : "dois lugares novos"} no seu mapa.` : "um mapa riscado a carvão, mas você já conhece o que ele mostra."));
      break;
    }
    case "carroca":
      ev.push(...lore(story, "diario", find, "entre as sacas, uma página de diário:"));
      break;
    case "mirante":
      stats.maxStamina += MIRANTE_STAMINA;
      ev.push(toast(`do alto o ar é mais fácil: +${MIRANTE_STAMINA} de fôlego máximo.`));
      break;
    case "ruina":
      ev.push(...lore(story, "ruina", find, "gravado na pedra:"));
      break;
    case "bote": {
      const room = story.maxBolts - story.items.virote;
      if (room > 0) grantItem(story, ev, "virote", Math.min(BOTE_VIROTES, room));
      else grantGold(story, ev, BOTE_OURO);
      ev.push(toast("um estojo de virotes secos, guardado fora d'água."));
      break;
    }
    case "esconderijo":
      stats.headMult += FACA_HEAD_MULT;
      ev.push(toast(`uma faca de contrabandista: achar o pescoço rende +${String(FACA_HEAD_MULT).replace(".", ",")}x no crítico na cabeça.`));
      break;
    case "altar": {
      ev.push(...lore(story, "altar", find, "riscado nos sulcos:"));
      const refill = story.maxFlasks - story.items.pocao;
      if (refill > 0) grantItem(story, ev, "pocao", refill);
      ev.push(toast(refill > 0 ? "os sulcos esquentam e os frascos na bolsa se enchem." : "os sulcos esquentam. Seus frascos já estavam cheios."));
      break;
    }
  }
  return ev;
}
