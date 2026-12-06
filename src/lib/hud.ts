/** Barra em ASCII: `[#####.....]`. `frac` fora de 0..1 é cortado. */
export function bar(frac: number, width: number, fill = "#", empty = "."): string {
  const f = Math.min(1, Math.max(0, frac || 0));
  // qualquer resto de vida mostra ao menos um bloco: barra vazia só com zero
  const full = f > 0 ? Math.max(1, Math.round(f * width)) : 0;
  return `[${fill.repeat(full)}${empty.repeat(width - full)}]`;
}

/** O yaw que olha de (x, z) pra (tx, tz) (yaw 0 olha pra -z; cresce virando à esquerda). */
export const yawTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** Os oito pontos cardeais, do norte (−z) pra leste (+x), de 45° em 45°. */
export const CARDINALS = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"] as const;
export type Cardinal = (typeof CARDINALS)[number];

/** O ponto cardeal do vetor (dx, dz) do mundo: norte é −z, leste é +x (a mesma convenção da bússola). */
export function cardinalOf(dx: number, dz: number): Cardinal {
  const a = Math.atan2(dx, -dz); // 0 no norte, cresce pro leste
  return CARDINALS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

/** "ao norte", "ao sul", "a leste"…: a preposição que cada ponto pede. */
export const toward = (c: Cardinal): string => (c === "norte" || c === "sul" ? `ao ${c}` : `a ${c}`);

/** Diferença de ângulos em (-π, π]. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Até quantos radianos do olhar (±30°) um som conta como "à frente". */
export const HOWL_FRONT = (30 * Math.PI) / 180;
/** Daí até 120° do olhar é o lado (esquerda ou direita); além disso é "atrás" (mesmo limite da bússola). */
export const HOWL_SIDE = (120 * Math.PI) / 180;

/**
 * Pra que lado fica `at`, visto de quem está em `from` olhando pra `yaw` (a convenção da bússola: yaw 0 olha
 * pra -z e cresce virando à esquerda). Devolve o ângulo relativo em (-π, π]: positivo é à esquerda.
 */
export const relativeBearing = (from: { x: number; z: number }, yaw: number, at: { x: number; z: number }): number => wrapAngle(yawTo(from.x, from.z, at.x, at.z) - yaw);

/**
 * A linha do uivo, relativa a quem ouve, com a seta no formato da bússola:
 * `um uivo, à frente` (±30°), `< um uivo, à esquerda` / `um uivo, à direita >` (até 120°) e
 * `<< um uivo, atrás` / `um uivo, atrás >>` (além disso, a seta dupla pro lado mais curto de virar).
 * `what` troca o nome do som (o rosnado usa a mesma linha).
 */
export function howlLine(from: { x: number; z: number }, yaw: number, at: { x: number; z: number }, what = "um uivo"): string {
  const rel = relativeBearing(from, yaw, at);
  const abs = Math.abs(rel);
  const left = rel > 0;
  if (abs <= HOWL_FRONT) return `${what}, à frente`;
  if (abs <= HOWL_SIDE) return left ? `< ${what}, à esquerda` : `${what}, à direita >`;
  return left ? `<< ${what}, atrás` : `${what}, atrás >>`;
}

/**
 * A linha do rosnado (caça que começa de perto): só quando o lobo NÃO está à frente. Na frente ele já está na
 * tela, e a linha seria ruído por cima do combate; de lado ou atrás é o único aviso. `null` = sem linha (o som sai).
 */
export function growlLine(from: { x: number; z: number }, yaw: number, at: { x: number; z: number }): string | null {
  return Math.abs(relativeBearing(from, yaw, at)) <= HOWL_FRONT ? null : howlLine(from, yaw, at, "um rosnado");
}

/**
 * Pan (-1 esquerda .. 1 direita) e ganho (0..1) do uivo pra quem ouve: o lado vem do seno do ângulo
 * relativo; atrás o som vai pro centro e fica mais baixo (até 55% no sentido contrário ao olhar).
 */
export function howlMix(from: { x: number; z: number }, yaw: number, at: { x: number; z: number }): { pan: number; gain: number } {
  const rel = relativeBearing(from, yaw, at);
  const pan = Math.max(-1, Math.min(1, -Math.sin(rel)));
  const gain = 1 - 0.45 * Math.max(0, -Math.cos(rel));
  return { pan: Object.is(pan, -0) ? 0 : pan, gain };
}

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

/** Meia-largura (rad) em que um sinal que não é o objetivo pode acompanhar a missão na legenda: ±7° (cerca de 3 colunas). */
export const CAPTION_SIDE_WINDOW = (7 * Math.PI) / 180;

/** O que separa a missão do outro sinal na legenda de duas partes. */
const CAPTION_SEP = "   ·   ";

/** `! Odila · 90 m`: sinal, nome (ou o rótulo do tipo) e distância. */
function captionBody(m: Marker): string {
  const name = m.name ?? MARKER_LABEL[m.glyph];
  return [m.glyph, name, m.dist === undefined ? "" : `· ${Math.round(m.dist)} m`].filter((t) => t).join(" ");
}

/** O marcador mais perto do centro (dentro de `win` rad); empate no rumo: o mais perto em metros. */
function nearestToCenter(yaw: number, markers: readonly Marker[], win: number): Marker | null {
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
  return best;
}

/**
 * A legenda fixa sob a bússola, numa linha de `width` colunas, centrada: ela diz sempre o que a missão
 * pede (o marcador com `pin`).
 * 1. Com objetivo: `! Odila · 90 m` quando ele está dentro de `win` rad do centro; fora, com a seta pro
 *    lado da virada (`< ! Odila · 90 m`, `! Odila · 90 m >`) e seta dupla (`<<` / `>>`) além de
 *    `CAPTION_BEHIND`. Se um outro sinal está bem no centro (`CAPTION_SIDE_WINDOW`) e as duas partes
 *    cabem inteiras na largura, ele vai junto: `! Odila · 90 m >   ·   ? lugar novo · 126 m`.
 * 2. Sem alvo mas com missão ativa (`objective`, o texto dela): o texto, e o outro sinal junto se couber.
 *    Sem missão nenhuma: o sinal mais perto do centro, dentro de `win` (empate: o mais perto em metros).
 * 3. Sem nada disso, só espaços (o tamanho fixo mantém a caixa do HUD parada).
 */
export function compassCaption(yaw: number, width: number, markers: readonly Marker[], win = CAPTION_WINDOW, objective = ""): string {
  const goal = markers.filter((m) => m.pin).sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity))[0];
  let text = "";
  if (goal) {
    const d = wrapAngle(goal.yaw - yaw);
    text = captionBody(goal);
    if (Math.abs(d) > win) {
      const dir = Math.abs(d) > CAPTION_BEHIND ? 2 : 1;
      // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
      text = d > 0 ? `${"<".repeat(dir)} ${text}` : `${text} ${">".repeat(dir)}`;
    }
    const other = nearestToCenter(yaw, markers.filter((m) => !m.pin), CAPTION_SIDE_WINDOW);
    if (other) {
      const both = text + CAPTION_SEP + captionBody(other);
      if (both.length <= width) text = both;
    }
  } else if (objective !== "") {
    // missão sem alvo no mundo (caçar, juntar): a legenda diz o que ela pede, em texto, e não um sinal qualquer
    text = objective;
    const other = nearestToCenter(yaw, markers, CAPTION_SIDE_WINDOW);
    if (other) {
      const both = text + CAPTION_SEP + captionBody(other);
      if (both.length <= width) text = both;
    }
  } else {
    const near = nearestToCenter(yaw, markers, win);
    if (near) text = captionBody(near);
  }
  text = text.slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return " ".repeat(left) + text + " ".repeat(width - left - text.length);
}

/** Total pequeno não é muro: até aqui o "N de TOTAL" aparece desde o primeiro achado. */
export const TALLY_SMALL_TOTAL = 30;
/** Com total grande (centenas de miúdos), o total só aparece depois de tantos achados: vira meta, não muro. */
export const TALLY_SHOW_TOTAL_AT = 100;

/**
 * A contagem de um colecionável no diário. Zero: nenhum número, só o convite `invite`. De 1 em diante:
 * só quantos achou (`3`); o total entra (`103 de 144`) quando é pequeno ou depois de `TALLY_SHOW_TOTAL_AT`.
 */
export function tally(found: number, total: number, invite: string): string {
  if (found <= 0) return invite;
  return total <= TALLY_SMALL_TOTAL || found >= TALLY_SHOW_TOTAL_AT ? `${found} de ${total}` : `${found}`;
}

/** Colunas que cabem com folga numa linha do painel do diário (a caixa tem 74ch, mas a fonte real mede mais largo). */
export const PANEL_ROW_WIDTH = 58;

/**
 * Uma linha de lista do diário, `  rótulo   valor`. Se não cabe em `width` colunas, o valor desce inteiro
 * pra linha de baixo, recuado: nunca sobra uma palavra sozinha pendurada no fim (o navegador quebrava
 * onde dava). Valor ainda maior que a linha de baixo quebra por palavras, com o mesmo recuo.
 */
export function listRow(label: string, value: string, width = PANEL_ROW_WIDTH, indent = 6): string {
  const first = `  ${label}   ${value}`;
  if (first.length <= width) return first;
  const room = Math.max(8, width - indent);
  const lines: string[] = [];
  let line = "";
  for (const w of value.split(" ")) {
    if (line !== "" && line.length + 1 + w.length > room) {
      lines.push(line);
      line = w;
    } else line = line === "" ? w : `${line} ${w}`;
  }
  if (line !== "") lines.push(line);
  return [`  ${label}`, ...lines.map((l) => " ".repeat(indent) + l)].join("\n");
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
