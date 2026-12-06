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
import type { PlaceId } from "../world/layout";
import { PACKS } from "./actors";
import { LACO_NOTES, MARCA_NOTES, PEDRA_NOTES } from "./lore";
import { ALFORJE_NOTES, ALJAVA_NOTES, COLMEIA_TEXTS, ERVA_TEXTS, ESCONDERIJO_NOTES, JIRAU_NOTES, OSSADA_NOTES, TOCA_TEXTS, type MinorTarget, type TocaOutcome } from "./minorLore";
import { boneReveal, scoutReveal, snareMark } from "./scout";
import { addNote, gainXp, grantGold, grantItem, NOTES_TITLE, type Story, type StoryEvent } from "./story";

/** Virotes da aljava esquecida (cabe o que couber; aljava cheia vira um pouco de XP). Poucos: munição é recurso. */
export const ALJAVA_BOLTS = 2;
/** Quantas ervas de frasco fazem um frasco: o sumo de uma só não enche nada (e `economy.test.ts` conta esses frascos). */
export const ERVAS_PER_FLASK = 3;
/** Ouro: pele de bicho que fugiu da toca (ou a carne, se a vida já está cheia) e o troco do esconderijo. */
export const FUGA_GOLD = 2;
export const ESCONDERIJO_GOLD = 2;
/** Vida que a carne de uma toca devolve. */
export const CARNE_HEAL = 9;
/** Experiência: aljava cheia, alforje, erva, pedra riscada (além da nota), ninho e marco lido. */
export const ALJAVA_XP = 2;
export const ALFORJE_XP = 4;
export const ERVA_XP = 2;
export const PEDRA_XP = 3;
export const LACO_XP = 3;
export const MARCA_XP = 3;
/** Os três de mata: a vista do jirau (nota, XP e uma pista no mapa), o mel da árvore oca (cura; vida cheia vira XP) e a ossada (nota, XP e o rumo do achado ou lugar por descobrir mais perto). Nenhum dá ouro, frasco nem virote. */
export const JIRAU_XP = 3;
export const COLMEIA_XP = 3;
export const OSSADA_XP = 4;
/** Vida que o mel devolve. */
export const MEL_HEAL = 5;
/**
 * Só as primeiras colmeias (as seis de palha, as originais) curam vida: o mel é poção disfarçada e entra no modelo de
 * `economy.test.ts`. As outras (a ordem dentro do tipo a partir daqui: as da rodada 15 em diante) enchem o FÔLEGO, que já volta de graça: quem aplica o efeito `stamina` (`overworld.ts`) enche o fôlego do besteiro.
 */
export const COLMEIAS_DE_PALHA = 6;
export const NINHO_XP = 6;
export const MARCO_XP = 8;
/** O prêmio de quem lê os `MARCOS_CORE` primeiros marcos: o frasco máximo sobe (e o novo já vem cheio). */
export const MARCOS_FLASKS = 1;

const toast = (text: string): StoryEvent => ({ type: "toast", text });

/** Quem sabe o que o miúdo precisa: achados, marcos e miúdos que o besteiro já resolveu, e a vida dele agora. */
export type MinorCtx = {
  found: readonly number[];
  marksRead: readonly number[];
  minorsTaken: readonly number[];
  hp: number;
  maxHp: number;
  /** Lugares já descobertos (a marca de batedor só revela o que falta); vazio se quem chama não sabe. */
  discovered?: readonly PlaceId[];
};

/** O que sobra pra quem chama aplicar fora da história. */
export type MinorEffect = { type: "heal"; hp: number } | { type: "wolves"; n: number } | { type: "stamina" };

/** Desfecho de uma toca, fixo pelo id (sorteio por hash, sem `Math.random`). */
export function tocaOutcome(m: Minor): TocaOutcome {
  const r = hash2(m.id, 7, 33);
  return r < 0.3 ? "fuga" : r < 0.55 ? "lobos" : r < 0.75 ? "esconderijo" : "ninho";
}

/** Onde moram os lobos: o centro de cada matilha de mata e as tocas de lobo (o que o laço de caçador pode marcar). */
export const wolfDens = (all: readonly Minor[]): { x: number; z: number }[] => [
  ...PACKS.map(([x, z]) => ({ x, z })),
  ...all.filter((q) => q.kind === "toca" && tocaOutcome(q) === "lobos").map((q) => ({ x: q.x, z: q.z })),
];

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
    case "laco":
      return LACO_NOTES[i]?.text ?? null;
    case "marca":
      return MARCA_NOTES[i]?.text ?? null;
    case "jirau":
      return JIRAU_NOTES[i]?.text ?? null;
    case "colmeia":
      return COLMEIA_TEXTS[i] ?? null;
    case "ossada":
      return OSSADA_NOTES[i]?.text ?? null;
    case "erva":
      return ERVA_TEXTS[i] ?? null;
    case "toca": {
      const o = tocaOutcome(m);
      return o === "esconderijo" ? (ESCONDERIJO_NOTES[i]?.text ?? null) : (TOCA_TEXTS[o][i] ?? null);
    }
  }
}

/** O alvo fixo do bilhete, alforje ou esconderijo de um miúdo; null nos tipos que não apontam. */
export function minorTarget(m: Minor, all: readonly Minor[]): MinorTarget | null {
  const i = ordinal(m, all);
  switch (m.kind) {
    case "aljava":
      return ALJAVA_NOTES[i]?.target ?? null;
    case "alforje":
      return ALFORJE_NOTES[i]?.target ?? null;
    case "toca":
      return tocaOutcome(m) === "esconderijo" ? (ESCONDERIJO_NOTES[i]?.target ?? null) : null;
    case "jirau":
      return JIRAU_NOTES[i]?.target ?? null;
    default:
      return null;
  }
}

/** Posição de um alvo (o miúdo alvo vem de `all`). */
export function targetPos(t: MinorTarget, all: readonly Minor[]): { x: number; z: number } | null {
  if (t.type === "achado") return finds().find((f) => f.id === t.id) ?? null;
  if (t.type === "marco") return WAYMARKS[t.index] ?? null;
  return all.find((q) => q.id === t.id) ?? null;
}

/** O que o rabisco fez: marcou um lugar novo, repetiu um já marcado, ou mostrou um lugar que o besteiro já visitou. */
export type PointResult = "novo" | "marcado" | "visitado";

/** Marca no mapa o alvo fixo do rabisco (uma pista `*`), a menos que o besteiro já tenha estado lá. */
export function pointTo(story: Story, target: MinorTarget, ctx: Pick<MinorCtx, "found" | "marksRead" | "minorsTaken">): PointResult {
  const mark = (heard: number[], id: number, visited: boolean): PointResult => {
    if (visited) return "visitado";
    if (heard.includes(id)) return "marcado";
    heard.push(id);
    return "novo";
  };
  if (target.type === "achado") return mark(story.heardHints, target.id, ctx.found.includes(target.id));
  if (target.type === "marco") return mark(story.heardMarks, target.index, ctx.marksRead.includes(target.index));
  return mark(story.heardMinors, target.id, ctx.minorsTaken.includes(target.id));
}

/** Nota no diário (se nova) e o aviso com o título. */
function note(story: Story, id: string, ev: StoryEvent[], intro: string): void {
  if (addNote(story, id)) ev.push(toast(`${intro} Nota no diário: ${NOTES_TITLE(id)}.`));
}

const POINT_TOAST: Readonly<Record<PointResult, string>> = {
  novo: "no verso, um rabisco de mapa: um lugar novo marcado no seu mapa.",
  marcado: "o rabisco aponta um lugar que já está marcado no seu mapa.",
  visitado: "o rabisco mostra um lugar onde você já esteve.",
};

/** O rabisco de mapa de um bilhete: marca o alvo fixo do miúdo e conta o que fez. */
function point(story: Story, ctx: MinorCtx, m: Minor, all: readonly Minor[], ev: StoryEvent[]): void {
  const target = minorTarget(m, all);
  if (target) ev.push(toast(POINT_TOAST[pointTo(story, target, ctx)]));
}

/** Espreme as ervas guardadas: a cada `ERVAS_PER_FLASK`, um frasco, enquanto houver lugar na bolsa. */
export function squeezeHerbs(story: Story): StoryEvent[] {
  const ev: StoryEvent[] = [];
  while (story.herbs >= ERVAS_PER_FLASK && story.items.pocao < story.maxFlasks) {
    story.herbs -= ERVAS_PER_FLASK;
    grantItem(story, ev, "pocao", 1);
    ev.push(toast("o sumo de três ervas guardadas enche um frasco vazio."));
  }
  return ev;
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
      point(story, ctx, m, all, ev);
      break;
    }
    case "erva": {
      gainXp(story, ev, ERVA_XP);
      ev.push(toast(ERVA_TEXTS[i] ?? "uma erva de frasco."));
      story.herbs += 1;
      const squeezed = squeezeHerbs(story);
      ev.push(...squeezed);
      if (squeezed.length === 0 && story.herbs >= ERVAS_PER_FLASK) {
        ev.push(toast(`${story.herbs} ervas guardadas: o sumo espera um frasco vazio e enche o primeiro que esvaziar.`));
      } else if (squeezed.length === 0) {
        const left = ERVAS_PER_FLASK - story.herbs;
        ev.push(toast(`${story.herbs} de ${ERVAS_PER_FLASK} ervas guardadas: ${left === 1 ? "mais uma" : `mais ${left}`} e dá um frasco.`));
      }
      break;
    }
    case "alforje":
      note(story, `alforje.${i}`, ev, "o alforje de um viajante que não chegou.");
      gainXp(story, ev, ALFORJE_XP);
      point(story, ctx, m, all, ev);
      break;
    case "pedra": {
      const id = pedraNoteId(m, all);
      note(story, id, ev, "riscos na pedra.");
      gainXp(story, ev, PEDRA_XP);
      break;
    }
    case "laco":
      note(story, `laco.${i}`, ev, "um laço de caçador, armado e esquecido.");
      gainXp(story, ev, LACO_XP);
      // informação, não ouro: a matilha ou toca de lobo mais perto vai pro mapa
      ev.push(...snareMark(story, m, wolfDens(all)));
      break;
    case "marca":
      note(story, `marca.${i}`, ev, "a marca de um batedor.");
      gainXp(story, ev, MARCA_XP);
      // informação, não ouro: o lugar ou achado por descobrir mais perto vai pro mapa e pra bússola
      ev.push(...scoutReveal(story, { discovered: ctx.discovered ?? [], found: ctx.found, marksRead: ctx.marksRead }, m));
      break;
    case "jirau":
      note(story, `jirau.${i}`, ev, "do alto do jirau, a vista.");
      gainXp(story, ev, JIRAU_XP);
      // informação, não ouro: o lugar do texto vai pro mapa como pista
      point(story, ctx, m, all, ev);
      break;
    case "colmeia":
      if (i >= COLMEIAS_DE_PALHA) {
        // árvore oca nova: o mel dá fôlego (de graça de qualquer jeito, não vale ouro), nunca vida; XP e o aviso sempre
        ev.push(toast(`${COLMEIA_TEXTS[i] ?? "o mel de uma árvore oca."} O fôlego volta inteiro.`));
        gainXp(story, ev, COLMEIA_XP);
        effect = { type: "stamina" };
      } else if (ctx.hp < ctx.maxHp) {
        ev.push(toast(`${COLMEIA_TEXTS[i] ?? "o mel de uma árvore oca."} +${MEL_HEAL} de vida.`));
        effect = { type: "heal", hp: MEL_HEAL };
      } else {
        ev.push(toast(COLMEIA_TEXTS[i] ?? "o mel de uma árvore oca."));
        gainXp(story, ev, COLMEIA_XP);
      }
      break;
    case "ossada":
      note(story, `ossada.${i}`, ev, "a ossada de um alce.");
      gainXp(story, ev, OSSADA_XP);
      // informação, não ouro: o focinho do crânio aponta o achado ou lugar por descobrir mais perto (40 a 150 m)
      ev.push(...boneReveal(story, { discovered: ctx.discovered ?? [], found: ctx.found, marksRead: ctx.marksRead }, m));
      break;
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
        point(story, ctx, m, all, ev);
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
 * Quantos marcos lidos valem o frasco máximo: QUAISQUER 12 dos que existem (o aviso diz "12 de N bastam", com o N do mundo). O frasco sobe uma vez
 * (marca `MARCOS_FLAG` em `story.flags`); os marcos de depois dão só nota e XP, então o prêmio não infla.
 */
export const MARCOS_CORE = 12;

/** Marca em `story.flags` de que o frasco dos marcos já foi dado (nunca se dá duas vezes, mesmo com 13 ou 18 marcos lidos). */
export const MARCOS_FLAG = "marcos.frasco";

/** Dá o frasco máximo dos marcos, uma vez só: sobe a bolsa, enche o novo e marca. Devolve se deu. */
function giveMarcosFlask(story: Story, stats: Stats, ev: StoryEvent[]): boolean {
  if (story.flags[MARCOS_FLAG]) return false;
  story.flags[MARCOS_FLAG] = true;
  stats.maxFlasks += MARCOS_FLASKS;
  story.maxFlasks = stats.maxFlasks;
  grantItem(story, ev, "pocao", MARCOS_FLASKS);
  return true;
}

/** Versão da regra do prêmio dos marcos que o save grava (`marcos` no save): 0 é o save sem número, de antes da marca. */
export const MARCOS_RULE = 1;

/** Antes da marca o prêmio era dos 12 PRIMEIROS marcos (índices 0 a 11): `read` já os tinha todos? */
const hadOldPrize = (read: readonly number[]): boolean => Array.from({ length: MARCOS_CORE }, (_, i) => i).every((i) => read.includes(i));

/**
 * Migração do prêmio dos marcos, ao CARREGAR o save (não na próxima leitura: quem já leu todos nunca mais lê). Só mexe em
 * save de versão menor que `MARCOS_RULE` (sem número) e sem a marca, com `MARCOS_CORE` marcos lidos ou mais:
 *  - já tinha os 12 primeiros: o frasco veio naquele dia (regra antiga), só falta a marca: sem frasco em dobro;
 *  - senão a regra antiga nunca deu: dá agora o frasco e põe a marca.
 * Um save da regra `===` da rodada 10 (frasco ao 12º lido, quaisquer 12) que não leu os 12 primeiros é indistinguível de um
 * save sem prêmio, porque o save não tinha versão: esse caso, e só ele, pode ganhar o frasco uma vez de novo.
 */
export function migrateMarcos(story: Story, stats: Stats, read: readonly number[], version: number): StoryEvent[] {
  if (version >= MARCOS_RULE || story.flags[MARCOS_FLAG] || read.length < MARCOS_CORE) return [];
  if (hadOldPrize(read)) {
    story.flags[MARCOS_FLAG] = true;
    return [];
  }
  const ev: StoryEvent[] = [];
  if (giveMarcosFlask(story, stats, ev)) ev.push(toast(`${MARCOS_CORE} marcos lidos: +${MARCOS_FLASKS} frasco máximo.`));
  return ev;
}

/**
 * Ler a inscrição de um marco: a nota de lore (`marco.<i>`) e XP. `read` já inclui este marco; ao completar
 * `MARCOS_CORE` marcos quaisquer, o frasco máximo sobe (uma vez: é o marco que os completa).
 */
export function marcoReward(story: Story, stats: Stats, index: number, read: readonly number[], total: number): StoryEvent[] {
  const ev: StoryEvent[] = [];
  const id = `marco.${index}`;
  addNote(story, id);
  gainXp(story, ev, MARCO_XP);
  const hint = read.length < MARCOS_CORE ? ` (${MARCOS_CORE} de ${total} bastam pro frasco)` : "";
  ev.push(toast(`marco ${read.length} de ${total}${hint}: ${NOTES_TITLE(id)}.`));
  // save de antes da marca já foi migrado ao carregar (`migrateMarcos`): aqui a marca decide
  if (read.length >= MARCOS_CORE && giveMarcosFlask(story, stats, ev)) ev.push(toast(`${MARCOS_CORE} marcos lidos: +${MARCOS_FLASKS} frasco máximo.`));
  return ev;
}
