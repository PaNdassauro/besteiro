/**
 * Maioria ao longe: o casamento de glifo decide célula a célula e deixa, nas massas de longe, ilha e dente de uma ou
 * duas células. Um passe na grade de células conserta: a célula troca de tom quando `flip` ou mais das 8 vizinhas
 * têm o tom oposto, em `passes` voltas. Na última, a reta vertical de `straight` ou mais linhas entre tinta e papel
 * ganha um traço do lado da tinta (desenhar a reta em vez de deixá-la como corte de bloco).
 * Este é o espelho do passe MERGE do filtro (`render/obra.ts`); a sonda compara os dois.
 */
export const FAR_MERGE = { flip: 6, passes: 2, straight: 4 } as const;
// o filtro termina as voltas no alvo certo só com número par (ver `merge` em `render/obra.ts`)
if (FAR_MERGE.passes % 2 !== 0) throw new Error("FAR_MERGE.passes tem de ser par");

/**
 * Quantas vizinhas opostas bastam pra trocar, quando só `n` das 8 existem (beira e canto da tela): a mesma fração
 * de `flip` em 8, arredondada pra cima. Miolo (8): 6; beira (5): 4; canto (3): 3. Contando a célula da beira no
 * lugar da vizinha que não existe, o canto nunca passava de 5 e nunca trocava.
 */
export function flipNeed(n: number): number {
  return Math.ceil((FAR_MERGE.flip * n) / 8);
}

/** `loose`: 0 = não mexer (perto, figura, acento); 1 = pode trocar e a marca some; 2 = pode trocar e o traço fica. */
export type MergeCell = { glyph: number; paper: boolean; loose: 0 | 1 | 2 };

/** Uma volta. Linha 0 embaixo (como o alvo do filtro); na maioria só contam as vizinhas que existem (`flipNeed`). `bar`: o glifo `|`. */
export function mergePass(cells: readonly MergeCell[], cols: number, rows: number, last: boolean, bar: number): MergeCell[] {
  const at = (x: number, y: number): MergeCell => cells[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
  const out: MergeCell[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const me = at(x, y);
      if (me.loose === 0) {
        out.push(me);
        continue;
      }
      let opp = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || x + dx < 0 || x + dx > cols - 1 || y + dy < 0 || y + dy > rows - 1) continue;
          n++;
          if (at(x + dx, y + dy).paper !== me.paper) opp++;
        }
      }
      if (opp >= flipNeed(n)) {
        out.push({ glyph: me.loose === 2 ? me.glyph : 0, paper: !me.paper, loose: me.loose });
        continue;
      }
      let next = me;
      if (last && !me.paper && me.glyph === 0) {
        for (const side of [-1, 1]) {
          let run = 1;
          for (const sgn of [-1, 1]) {
            for (let k = 1; k < FAR_MERGE.straight; k++) {
              const oy = y + k * sgn;
              if (oy < 0 || oy > rows - 1) break;
              if (at(x, oy).paper || !at(x + side, oy).paper) break;
              run++;
            }
          }
          if (at(x + side, y).paper && run >= FAR_MERGE.straight) {
            next = { glyph: bar, paper: false, loose: me.loose };
            break;
          }
        }
      }
      out.push(next);
    }
  }
  return out;
}

/** Todas as voltas. */
export function mergeCells(cells: readonly MergeCell[], cols: number, rows: number, bar: number): MergeCell[] {
  let cur = [...cells];
  for (let i = 0; i < FAR_MERGE.passes; i++) cur = mergePass(cur, cols, rows, i === FAR_MERGE.passes - 1, bar);
  return cur;
}
