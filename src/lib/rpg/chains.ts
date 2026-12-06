/**
 * O fim das três cadeias de miúdos (aljava → alforje → esconderijo → achado): quem tem os três elos E revirou o
 * achado final, em qualquer ordem, conclui a história. Ganha um objeto único com nome (sem preço: ninguém compra), uma nota
 * de diário "história concluída" e libera uma fala nova de um personagem. Sem os elos o achado dá só o prêmio normal.
 */
import type { Find } from "../world/finds";
import { FIM_NOTES } from "./minorLore";
import { addNote, CHAIN_FLAG, grantItem, NOTES_TITLE, type ItemId, type Story, type StoryEvent } from "./story";

export type ChainId = keyof typeof CHAIN_FLAG;

export type Chain = {
  id: ChainId;
  /** Ids dos três miúdos, na ordem: aljava, alforje, esconderijo. */
  elos: readonly [number, number, number];
  /** O achado onde a cadeia termina. */
  find: number;
  /** O objeto de história que fecha a cadeia. */
  item: ItemId;
  /** Quem tem a fala nova (`story.ts`, só com a cadeia fechada). */
  npc: "ilse" | "saga" | "hakon";
};

export const CHAINS: readonly Chain[] = [
  { id: "irmao", elos: [38, 47, 67], find: 20, item: "remo", npc: "ilse" },
  { id: "pescadora", elos: [0, 25, 34], find: 4, item: "anzol", npc: "saga" },
  { id: "guarda", elos: [43, 36, 70], find: 9, item: "cartaSoldado", npc: "hakon" },
];

/** A cadeia que termina neste achado, se alguma. */
export const chainEndingAt = (find: Pick<Find, "id">): Chain | undefined => CHAINS.find((c) => c.find === find.id);

/** Os três elos já foram pegos? */
export const chainReady = (c: Chain, minorsTaken: readonly number[]): boolean => c.elos.every((id) => minorsTaken.includes(id));

/**
 * O aviso quando a conclusão vem pelo ÚLTIMO ELO, com o achado final já revirado antes: o besteiro lembra do que viu
 * lá e o objeto "estava com ele o tempo todo, sem nome" (nada de teletransporte).
 */
const RECALL: Readonly<Record<ChainId, string>> = {
  irmao: "o cabo com nós da Cova do Náufrago agora tem dono. O remo que você pegou lá estava na bolsa o tempo todo, sem nome.",
  pescadora: "a palavra riscada na Pedra da Última Palavra agora tem voz. O anzol de osso que você levou de lá estava na bolsa o tempo todo, sem nome.",
  guarda: "a fenda atrás da estátua da Ruína da Sentinela agora faz sentido. A carta que você tirou de lá estava na bolsa o tempo todo, sem nome.",
};

/**
 * Conclui toda cadeia cujas duas condições são verdadeiras (achado final revirado E os três elos pegos), em qualquer
 * ordem, uma vez só por cadeia: objeto, nota "história concluída" e a marca que libera a fala.
 * `justFound` é o achado que acabou de ser revirado (ainda pode não estar em `found`).
 */
export function concludeChains(story: Story, found: readonly number[], minorsTaken: readonly number[], justFound?: number): StoryEvent[] {
  const ev: StoryEvent[] = [];
  for (const c of CHAINS) {
    if (story.flags[CHAIN_FLAG[c.id]] === true || !chainReady(c, minorsTaken)) continue;
    if (c.find !== justFound && !found.includes(c.find)) continue;
    story.flags[CHAIN_FLAG[c.id]] = true;
    grantItem(story, ev, c.item, 1);
    const note = `fim.${c.id}`;
    addNote(story, note);
    const nome = FIM_NOTES[c.id].title.replace("História concluída: ", "");
    const lembra = c.find === justFound ? "" : `${RECALL[c.id]} `;
    ev.push({ type: "toast", text: `${lembra}História concluída: ${nome}. Nota no diário: ${NOTES_TITLE(note)}.` });
  }
  return ev;
}
