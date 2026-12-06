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

/** Prioridade de cada sinal quando dois disputam colunas vizinhas (0 vence): `!` > `?` > `$` > `o`. */
const MARK_RANK: Readonly<Record<string, number>> = { "!": 0, "?": 1, $: 2, o: 3 };
const rankOf = (m: Marker): number => (m.pin ? 0 : (MARK_RANK[m.glyph] ?? 4));

/**
 * A linha de marcadores da bússola, pra ir embaixo da de `compass()` (mesma largura e mesma faixa):
 * cada marcador na coluna do seu rumo, sem brigar com as letras dos pontos cardeais. Um marcador
 * com `pin` que está fora da faixa aparece na ponta, com uma seta separada do sinal (`< !` ou `! >`).
 * Dois sinais nunca ficam colados: sempre sobra ao menos um espaço entre eles. Quem tem menos
 * prioridade (`!` > `?` > `$` > `o`) sai uma coluna do caminho e, se não couber, fica de fora.
 */
export function compassMarks(yaw: number, width: number, span: number, markers: readonly Marker[]): string {
  const row: string[] = Array.from({ length: width }, () => " ");
  // colunas ocupadas (sinais e setas): um sinal novo só entra se a coluna e as duas vizinhas estão livres
  const taken: boolean[] = Array.from({ length: width }, () => false);
  const free = (k: number): boolean => k >= 0 && k < width && !taken[k - 1] && !taken[k] && !taken[k + 1];
  const put = (k: number, ch: string): void => {
    row[k] = ch;
    taken[k] = true;
  };
  const ordered = markers.map((m, i) => ({ m, i })).sort((x, y) => rankOf(x.m) - rankOf(y.m) || x.i - y.i);
  for (const { m } of ordered) {
    const d = wrapAngle(m.yaw - yaw);
    if (Math.abs(d) <= span / 2) {
      const c = Math.round((0.5 - d / span) * (width - 1));
      // vizinho à esquerda: tenta a coluna da direita primeiro, e vice-versa; na mesma coluna, fica de fora
      const tries = taken[c - 1] ? [c, c + 1] : taken[c + 1] ? [c, c - 1] : [c];
      const k = tries.find(free);
      if (k !== undefined) put(k, m.glyph);
    } else if (m.pin && width >= 5) {
      // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
      // (o espaço evita que "<!" ou "!>" se leia como um glifo só)
      const [arrow, glyph] = d > 0 ? [0, 2] : [width - 1, width - 3];
      if (!taken[arrow] && !taken[glyph] && !taken[glyph - 1] && !taken[glyph + 1]) {
        put(arrow, d > 0 ? "<" : ">");
        put(glyph, m.glyph);
      }
    }
  }
  return row.join("");
}

/** Um ponto com nome no mapa (lugar ou personagem), pra dar nome ao destino de uma missão. */
export type NamedSpot = { name: string; x: number; z: number };

/** Até que distância (m) o ponto com nome mais perto do alvo dá nome a ele. */
export const TARGET_NAME_RADIUS = 12;

/**
 * O nome do destino: o lugar ou a pessoa mais perto de `t` (até `radius` m); sem nenhum por perto,
 * `fallback` (o título da missão).
 */
export function targetName(t: { x: number; z: number }, spots: readonly NamedSpot[], fallback: string, radius = TARGET_NAME_RADIUS): string {
  let best = fallback;
  let bestD = Infinity;
  for (const s of spots) {
    const d = Math.hypot(s.x - t.x, s.z - t.z);
    if (d <= radius && d < bestD) {
      best = s.name;
      bestD = d;
    }
  }
  return best;
}

/** A partir de quantos radianos do centro o objetivo conta como "atrás" (seta dupla): 120°. */
export const CAPTION_BEHIND = (120 * Math.PI) / 180;

/**
 * A legenda fixa sob a bússola, numa linha de `width` colunas, centrada.
 * 1. Há sinal dentro de `win` rad do centro: o mais perto do centro (empate: o mais perto em metros),
 *    como `! Túmulo de Ossofundo · 120 m`.
 * 2. Senão, o objetivo (o marcador com `pin`) com a seta do lado pra onde virar: `< ! Odila · 90 m`
 *    ou `! Odila · 90 m >`; mais de `CAPTION_BEHIND` do centro, seta dupla (`<<` / `>>`).
 * 3. Sem nada disso, só espaços (o tamanho fixo mantém a caixa do HUD parada).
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
  const body = (m: Marker): string => {
    const name = m.name ?? MARKER_LABEL[m.glyph];
    return [m.glyph, name, m.dist === undefined ? "" : `· ${Math.round(m.dist)} m`].filter((t) => t).join(" ");
  };
  let text = "";
  if (best) text = body(best);
  else {
    // fora da janela: o objetivo mais perto em distância, com a seta pro lado da virada
    const goal = markers.filter((m) => m.pin).sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity))[0];
    if (goal) {
      const d = wrapAngle(goal.yaw - yaw);
      const dir = Math.abs(d) > CAPTION_BEHIND ? 2 : 1;
      // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
      text = d > 0 ? `${"<".repeat(dir)} ${body(goal)}` : `${body(goal)} ${">".repeat(dir)}`;
    }
  }
  text = text.slice(0, width);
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
