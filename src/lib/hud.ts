/** Barra em ASCII: `[#####.....]`. `frac` fora de 0..1 é cortado. */
export function bar(frac: number, width: number, fill = "#", empty = "."): string {
  const f = Math.min(1, Math.max(0, frac || 0));
  // qualquer resto de vida mostra ao menos um bloco: barra vazia só com zero
  const full = f > 0 ? Math.max(1, Math.round(f * width)) : 0;
  return `[${fill.repeat(full)}${empty.repeat(width - full)}]`;
}

/** O yaw que olha de (x, z) pra (tx, tz) (yaw 0 olha pra -z; cresce virando à esquerda). */
export const yawTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** Diferença de ângulos em (-π, π]. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * `pin`: o marcador nunca some; fora da faixa, gruda na ponta do lado em que está, com uma seta.
 * `name` e `dist` (metros) alimentam a legenda sob a bússola (`compassCaption`).
 */
export type Marker = { yaw: number; glyph: string; pin?: boolean; name?: string; dist?: number };

/** O que cada sinal significa (a mesma legenda da pausa): serve de nome quando o marcador não tem um. */
export const MARKER_LABEL: Readonly<Record<string, string>> = {
  "!": "objetivo",
  "?": "lugar novo",
  o: "lugar visitado",
  $: "seu ouro",
};

/** Meia-largura da janela (rad) em volta do centro da bússola em que um sinal ganha legenda: ±12°. */
export const CAPTION_WINDOW = (12 * Math.PI) / 180;

/**
 * Bússola em ASCII: uma faixa de `width` caracteres que mostra `span` radianos em volta do olhar.
 * Pontos cardeais em letra, tracinhos a cada 15°, e os marcadores por cima.
 */
export function compass(yaw: number, width: number, span: number, markers: readonly Marker[] = []): string {
  const row: string[] = Array.from({ length: width }, () => " ");
  const col = (a: number): number => Math.round((0.5 - wrapAngle(a - yaw) / span) * (width - 1));
  const inView = (a: number): boolean => Math.abs(wrapAngle(a - yaw)) <= span / 2;
  for (let d = 0; d < 360; d += 15) {
    const a = (-d * Math.PI) / 180; // virar à direita diminui o yaw
    if (inView(a)) row[col(a)] = d % 45 === 0 ? "|" : "'";
  }
  const cardinals: [string, number][] = [
    ["N", 0],
    ["NE", -Math.PI / 4],
    ["L", -Math.PI / 2],
    ["SE", (-3 * Math.PI) / 4],
    ["S", Math.PI],
    ["SO", (3 * Math.PI) / 4],
    ["O", Math.PI / 2],
    ["NO", Math.PI / 4],
  ];
  for (const [name, a] of cardinals) {
    if (!inView(a)) continue;
    const c = col(a) - Math.floor((name.length - 1) / 2);
    for (let i = 0; i < name.length; i++) if (c + i >= 0 && c + i < width) row[c + i] = name[i];
  }
  for (const m of markers) if (inView(m.yaw)) row[col(m.yaw)] = m.glyph;
  return row.join("");
}

/**
 * A linha de marcadores da bússola, pra ir embaixo da de `compass()` (mesma largura e mesma faixa):
 * cada marcador na coluna do seu rumo, sem brigar com as letras dos pontos cardeais. Um marcador
 * com `pin` que está fora da faixa aparece na ponta, com uma seta separada do sinal (`< !` ou `! >`).
 */
export function compassMarks(yaw: number, width: number, span: number, markers: readonly Marker[]): string {
  const row: string[] = Array.from({ length: width }, () => " ");
  const pinned: Marker[] = [];
  for (const m of markers) {
    const d = wrapAngle(m.yaw - yaw);
    if (Math.abs(d) <= span / 2) {
      if (m.pin) pinned.push(m);
      else {
        // sinais colados viram "o o o" ilegível: quem chega depois e cairia a menos de 3 colunas de outro, fica de fora
        const c = Math.round((0.5 - d / span) * (width - 1));
        let free = true;
        for (let k = Math.max(0, c - 2); k <= Math.min(width - 1, c + 2); k++) if (row[k] !== " ") free = false;
        if (free) row[c] = m.glyph;
      }
    } else if (m.pin && width >= 5) {
      // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
      // (o espaço evita que "<!" ou "!>" se leia como um glifo só)
      if (d > 0) {
        row[0] = "<";
        row[2] = m.glyph;
      } else {
        row[width - 3] = m.glyph;
        row[width - 1] = ">";
      }
    }
  }
  // o que tem `pin` vence os outros na mesma coluna
  for (const m of pinned) row[Math.round((0.5 - wrapAngle(m.yaw - yaw) / span) * (width - 1))] = m.glyph;
  return row.join("");
}

/**
 * A legenda fixa sob a bússola: o sinal mais perto do centro (dentro de `win` rad), como
 * `! Túmulo do Vigia · 120 m`, centrada numa linha de `width` colunas. Sem sinal na janela, a linha
 * sai só de espaços (o tamanho fixo mantém a caixa do HUD parada). Empate no rumo: o mais perto.
 */
export function compassCaption(yaw: number, width: number, markers: readonly Marker[], win = CAPTION_WINDOW): string {
  let best: Marker | null = null;
  let bestOff = Infinity;
  for (const m of markers) {
    const off = Math.abs(wrapAngle(m.yaw - yaw));
    if (off > win) continue;
    const tie = Math.abs(off - bestOff) < 1e-9;
    if (off < bestOff - 1e-9 || (tie && best !== null && (m.dist ?? Infinity) < (best.dist ?? Infinity))) {
      best = m;
      bestOff = off;
    }
  }
  if (!best) return " ".repeat(width);
  const name = best.name ?? MARKER_LABEL[best.glyph];
  const text = [best.glyph, name, best.dist === undefined ? "" : `· ${Math.round(best.dist)} m`].filter((t) => t).join(" ").slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return " ".repeat(left) + text + " ".repeat(width - left - text.length);
}

/** Número com vírgula decimal, sem zeros sobrando: `num(0.75) = "0,75"`, `num(2.5) = "2,5"`, `num(3) = "3"`. */
export function num(v: number, digits = 2): string {
  const t = v.toFixed(digits);
  return (t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t).replace(".", ",");
}

/** Arredonda um tamanho em pixels pra cima até um múltiplo da célula (caixa do HUD presa à grade). */
export const snapUp = (px: number, cell: number): number => Math.ceil(px / cell - 1e-6) * cell;

/** Posição (px) de uma caixa de largura `w` centrada numa tela de largura `screen`, num múltiplo da célula. */
export const snapCenter = (screen: number, w: number, cell: number): number => Math.round((screen - w) / 2 / cell) * cell;

/** Junta itens com três espaços, quebrando a linha antes de passar de `width` colunas (legenda do mapa). */
export function wrapList(items: readonly string[], width: number, gap = "   "): string {
  const lines: string[] = [];
  let line = "";
  for (const it of items) {
    if (line !== "" && line.length + gap.length + it.length > width) {
      lines.push(line);
      line = it;
    } else line = line === "" ? it : line + gap + it;
  }
  if (line !== "") lines.push(line);
  return lines.join("\n");
}
