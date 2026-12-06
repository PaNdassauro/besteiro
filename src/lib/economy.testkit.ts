/**
 * O jogador que NÃO limpa o vale (crítica da rodada 15, Dário), compartilhado por `economy.test.ts` (o ouro que ele tem antes do
 * primeiro dragão) e `lineage.besta.test.ts` (a curva da linhagem com a besta que esse ouro paga).
 */

/** Ele faz 70% dos achados e dos abates do vale... */
export const PARTIAL_SHARE = 0.7;
/** ...e antes do primeiro dragão já comprou metade das poções que a partida inteira compra. */
export const PARTIAL_POTION_SHARE = 0.5;
/**
 * A besta que o ouro dele paga antes do primeiro dragão (reforços de Bram, 0 a `BESTA_MAX`): o modelo de `economy.test.ts` mostra que os três
 * não fecham (faltam ~200 de ouro devolvendo o selo e ~120 vendendo) e que os dois primeiros sim; `economy.test.ts` trava este número.
 */
export const PARTIAL_BESTA = 2;
