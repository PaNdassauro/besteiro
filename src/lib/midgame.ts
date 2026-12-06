/**
 * `?mid`: um jogo pelo meio, pra print e depuração. Não é um cenário pintado à mão: cada achado passa pelo
 * prêmio de verdade (`rewardFind`) e cada abate pela experiência de verdade (`notify`), como se tivesse sido jogado.
 */
import { rewardFind, type Overworld } from "./overworld";
import { grantGold, notify } from "./rpg/story";
import { finds } from "./world/finds";
import type { PlaceId } from "./world/layout";

/** Achados já abertos, pistas ouvidas, lobos abatidos e lugares conhecidos nesse meio de jogo. */
export const MID = { found: 4, hinted: 6, wolves: 3, gold: 140 } as const;
const MID_PLACES: readonly PlaceId[] = ["vau", "encruzilhada", "pedras", "lago", "acampamento", "tumulo"];

export function midGame(s: Overworld): void {
  const st = s.story;
  st.quests.linhagem.stage = 2;
  st.quests.peles.stage = 1;
  st.quests.selo.stage = 1;
  st.items.virote = 34;
  grantGold(st, [], MID.gold); // pela regra do ouro, não atribuído à mão
  const all = finds();
  for (const f of all.slice(0, MID.found)) {
    if (s.found.includes(f.id)) continue;
    s.found.push(f.id);
    rewardFind(s, f);
  }
  for (const f of all.slice(MID.found, MID.found + MID.hinted)) if (!st.heardHints.includes(f.id)) st.heardHints.push(f.id);
  for (let i = 0; i < MID.wolves; i++) notify(st, { type: "kill", kind: "lobo" });
  st.items.pele = Math.max(st.items.pele, MID.wolves);
  for (const id of MID_PLACES) if (!s.discovered.includes(id)) s.discovered.push(id);
  // os avisos desses prêmios já "aconteceram": a tela abre limpa
  s.events.length = 0;
}
