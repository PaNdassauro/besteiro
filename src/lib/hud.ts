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

/** O mínimo de pan (0..1) do rosnado de trás: abaixo disso o som lê como "à frente". */
export const GROWL_BEHIND_PAN = 0.4;

/**
 * Pan e ganho do rosnado. Diferente do uivo (que vem de longe e perde força atrás), o rosnado é o aviso de um lobo
 * a até 18 m: o caso de uso é justamente ele ATRÁS, então o ganho é cheio em qualquer rumo (cortar o volume atrás
 * faria do aviso mais urgente o mais fraco). Atrás o pan também não vai pro centro seco, onde o som se lê como
 * "à frente": fica no lado do ombro mais perto (o mesmo lado que a seta de `growlLine` manda virar), com ao menos
 * `GROWL_BEHIND_PAN`. Em cima do eixo exato de trás (sem ombro mais perto) vale a esquerda, como na linha.
 */
export function growlMix(from: { x: number; z: number }, yaw: number, at: { x: number; z: number }): { pan: number; gain: number } {
  const rel = relativeBearing(from, yaw, at);
  const raw = Math.max(-1, Math.min(1, -Math.sin(rel)));
  if (Math.abs(rel) <= HOWL_SIDE) return { pan: Object.is(raw, -0) ? 0 : raw, gain: 1 };
  // yaw cresce virando à esquerda: rel positivo = lobo à esquerda = pan negativo
  const side = rel > 0 ? -1 : 1;
  return { pan: side * Math.max(Math.abs(raw), GROWL_BEHIND_PAN), gain: 1 };
}

/**
 * `pin`: o marcador nunca some; fora da faixa, gruda na ponta do lado em que está, com uma seta.
 * `name` e `dist` (metros) alimentam a legenda sob a bússola (`compassCaption`).
 */
export type Marker = { yaw: number; glyph: string; pin?: boolean; name?: string; dist?: number };

/** O que cada sinal significa (o `?` diz o mesmo que a legenda do mapa, "por descobrir"): serve de nome quando o marcador não tem um. */
export const MARKER_LABEL: Readonly<Record<string, string>> = {
  "!": "objetivo",
  "?": "lugar por descobrir",
  o: "lugar visitado",
  $: "seu ouro",
};

/** Quantos radianos a bússola mostra em volta do olhar (135°): a faixa visível dos marcadores. */
export const COMPASS_SPAN = Math.PI * 0.75;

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

/** Colunas de distância abaixo das quais dois marcadores do mesmo sinal viram um só (`?3`): colados, liam como um borrão. */
export const MARK_MERGE_COLS = 2;

/** Um marcador (ou grupo deles) da linha da bússola: o texto, a coluna do rumo e se leva o destaque `[ ]`. */
type Entry = { label: string; c: number; rank: number; focus: boolean; order: number; edge?: "<" | ">" };

/** Junta os marcadores de mesmo sinal a menos de `MARK_MERGE_COLS` colunas um do outro (em cadeia): `?` + `?` = `?2`. */
function clusterMarks(items: readonly { m: Marker; c: number; i: number }[], focus: Marker | null): Entry[] {
  const byGlyph = new Map<string, { m: Marker; c: number; i: number }[]>();
  for (const it of items) byGlyph.set(it.m.glyph, [...(byGlyph.get(it.m.glyph) ?? []), it]);
  const out: Entry[] = [];
  for (const [glyph, list] of byGlyph) {
    const sorted = [...list].sort((a, b) => a.c - b.c || a.i - b.i);
    let group: typeof sorted = [];
    const flush = (): void => {
      if (group.length === 0) return;
      const mean = Math.round(group.reduce((t, g) => t + g.c, 0) / group.length);
      out.push({
        label: group.length > 1 ? `${glyph}${group.length}` : glyph,
        c: mean,
        rank: rankOf(group[0].m),
        focus: group.some((g) => g.m === focus),
        order: Math.min(...group.map((g) => g.i)),
      });
      group = [];
    };
    for (const it of sorted) {
      if (group.length > 0 && it.c - group[group.length - 1].c >= MARK_MERGE_COLS) flush();
      group.push(it);
    }
    flush();
  }
  return out;
}

/**
 * A linha de marcadores da bússola, pra ir embaixo da de `compass()` (mesma largura e mesma faixa):
 * cada marcador na coluna do seu rumo, sem brigar com as letras dos pontos cardeais. Um marcador
 * com `pin` que está fora da faixa aparece na ponta, com uma seta separada do sinal (`< !` ou `! >`).
 * Dois sinais nunca ficam colados: sempre sobra ao menos um espaço entre eles. Quem tem menos
 * prioridade (`!` > `?` > `$` > `o`) sai uma coluna do caminho e, se não couber, fica de fora.
 * Marcadores do mesmo sinal a menos de `MARK_MERGE_COLS` colunas um do outro viram um só, com a contagem (`?3`):
 * três `?` na mesma borda eram um borrão, e o que sobrava na mesma coluna sumia sem aviso.
 * `focus` (o `?` de que a legenda fala, ver `compassFocus`) sai entre colchetes, `[?]` (ou `[?3]`, se juntou outros),
 * com um espaço de cada lado; os outros `?` ficam simples. Sem espaço pros colchetes (um `!` ou outro sinal perto demais), ele fica simples.
 */
export function compassMarks(yaw: number, width: number, span: number, markers: readonly Marker[], focus: Marker | null = null): string {
  const row: string[] = Array.from({ length: width }, () => " ");
  const taken: boolean[] = Array.from({ length: width }, () => false);
  // o texto `label` a partir da coluna k só entra se ele e uma coluna de cada lado estão livres
  const fits = (k: number, len: number): boolean => {
    if (k < 0 || k + len > width) return false;
    for (let q = k - 1; q <= k + len; q++) if (taken[q]) return false;
    return true;
  };
  const put = (k: number, text: string): void => {
    for (let q = 0; q < text.length; q++) {
      row[k + q] = text[q];
      taken[k + q] = true;
    }
  };
  const entries: Entry[] = [];
  const seen: { m: Marker; c: number; i: number }[] = [];
  markers.forEach((m, i) => {
    const d = wrapAngle(m.yaw - yaw);
    if (Math.abs(d) <= span / 2) {
      const c = Math.round((0.5 - d / span) * (width - 1));
      if (m.pin) entries.push({ label: m.glyph, c, rank: 0, focus: m === focus, order: i });
      else seen.push({ m, c, i });
    } else if (m.pin && width >= 5) {
      // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
      entries.push({ label: m.glyph, c: d > 0 ? 2 : width - 3, rank: 0, focus: false, order: i, edge: d > 0 ? "<" : ">" });
    }
  });
  entries.push(...clusterMarks(seen, focus));
  // o destacado vai antes dos outros `?`: os colchetes precisam de três colunas livres
  entries.sort((x, y) => x.rank - y.rank || Number(y.focus) - Number(x.focus) || x.order - y.order);
  for (const e of entries) {
    const { label, c } = e;
    const len = label.length;
    if (e.edge) {
      // fora da faixa: seta na ponta e o sinal duas colunas pra dentro (o espaço evita que "<!" ou "!>" se leia como um glifo só)
      const arrow = e.edge === "<" ? 0 : width - 1;
      if (!taken[arrow] && fits(c, 1)) {
        put(arrow, e.edge);
        put(c, label);
      }
      continue;
    }
    if (e.focus) {
      // colchetes em k-1 e k+len, e as colunas além deles livres (nada colado neles)
      const k = [c, c - 1, c + 1].find((x) => x >= 1 && x + len < width && fits(x - 1, len + 2) && !taken[x - 2] && !taken[x + len + 1]);
      if (k !== undefined) {
        put(k - 1, `[${label}]`);
        continue;
      }
    }
    // vizinho à esquerda: tenta a coluna da direita primeiro, e vice-versa; na mesma coluna, fica de fora
    const tries = taken[c - 1] ? [c, c + 1] : taken[c + len] ? [c, c - 1] : [c];
    const k = tries.find((x) => fits(x, len));
    if (k !== undefined) put(k, label);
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

/** Quantas letras de nome (com a reticência) a segunda parte da legenda precisa ter: menos que isso, ela não entra. */
const CAPTION_MIN_NAME = 8;

/** O sinal que a legenda mostra: o `?` vai entre colchetes, igual ao da faixa (`compassMarks`), pra ligar o texto a ele. */
export const FOCUS_GLYPH = "[?]";
const glyphOf = (m: Marker): string => (m.glyph === "?" ? FOCUS_GLYPH : m.glyph);

/** `! Odila · 90 m`: sinal, nome (ou o rótulo do tipo) e distância. */
function captionBody(m: Marker, name = m.name ?? MARKER_LABEL[m.glyph]): string {
  return [glyphOf(m), name, m.dist === undefined ? "" : `· ${Math.round(m.dist)} m`].filter((t) => t).join(" ");
}

/** Põe a seta da virada (`<`, `>`; dupla além de `CAPTION_BEHIND`) quando o sinal está fora da janela `win`. */
function arrowed(text: string, d: number, win: number): string {
  if (Math.abs(d) <= win) return text;
  const dir = Math.abs(d) > CAPTION_BEHIND ? 2 : 1;
  // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
  return d > 0 ? `${"<".repeat(dir)} ${text}` : `${text} ${">".repeat(dir)}`;
}

/** O que a legenda diz de um `?` que não está na faixa: pra que lado virar (`vire à esquerda`, `atrás de você`). */
function turnWords(d: number): string {
  if (Math.abs(d) > CAPTION_BEHIND) return "atrás de você";
  // yaw cresce virando à esquerda: diferença positiva = o alvo está à esquerda
  return d > 0 ? "vire à esquerda" : "vire à direita";
}

/**
 * O texto de um sinal que acompanha a missão (`? Cabana do Eremita · 126 m >`). Dentro da faixa, a seta da virada
 * quando ele está fora da janela `win`. Fora da faixa (nenhum `?` visível), a bússola não tem `?` pra ligar ao
 * texto: então a legenda diz em palavras pra que lado virar. A seta só no último caso (`arrowFallback`: a linha própria
 * do `?` é estreita demais pras palavras); na linha da missão, sem espaço pras palavras, o `?` desce pra linha própria.
 */
function companionText(yaw: number, m: Marker, win: number, span: number, room: number, name: string, arrowFallback: boolean): string {
  const d = wrapAngle(m.yaw - yaw);
  const body = captionBody(m, name);
  if (Math.abs(d) <= span / 2) return arrowed(body, d, win);
  const words = `${body} · ${turnWords(d)}`;
  return words.length <= room || !arrowFallback ? words : arrowed(body, d, 0);
}

/**
 * A parte da legenda do segundo sinal em no máximo `room` colunas. Não cabendo, o NOME é abreviado com reticências;
 * sobrando menos de `CAPTION_MIN_NAME` letras dele, não entra (`null`); com `abbreviate` falso, só entra inteira. Só o `?` abrevia (é ele que a legenda ensina):
 * um `o` ou `$` que não cabe inteiro fica de fora.
 */
function secondPart(yaw: number, m: Marker, win: number, span: number, room: number, abbreviate = true): string | null {
  const name = m.name ?? MARKER_LABEL[m.glyph] ?? "";
  const full = companionText(yaw, m, win, span, room, name, abbreviate);
  if (full.length <= room) return full;
  const keep = name.length - (full.length - room) - 1;
  if (!abbreviate || m.glyph !== "?" || keep < CAPTION_MIN_NAME - 1) return null;
  return companionText(yaw, m, win, span, room, `${name.slice(0, keep).trimEnd()}…`, true);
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
 * O sinal que acompanha a missão: o `?` mais perto do centro da faixa visível (o que o jogador está quase olhando);
 * sem nenhum `?` na faixa, o mais perto em metros. Sem nenhum `?`, o sinal que está bem no centro (`CAPTION_SIDE_WINDOW`).
 */
function companion(yaw: number, markers: readonly Marker[], span: number): Marker | null {
  const qs = markers.filter((m) => m.glyph === "?" && !m.pin);
  if (qs.length > 0) {
    const seen = nearestToCenter(yaw, qs, span / 2);
    return seen ?? qs.reduce((a, b) => ((b.dist ?? Infinity) < (a.dist ?? Infinity) ? b : a));
  }
  return nearestToCenter(yaw, markers.filter((m) => !m.pin), CAPTION_SIDE_WINDOW);
}

/**
 * O `?` de que a legenda fala (o que a faixa destaca com `[?]`), ou `null`: o mesmo sinal que `compassCaption` escolhe
 * pra acompanhar a missão (`companion`) ou, sem missão, o que está no centro da janela `win`; só conta se for um `?`.
 */
export function compassFocus(yaw: number, markers: readonly Marker[], win = CAPTION_WINDOW, objective = "", span = COMPASS_SPAN): Marker | null {
  const hasGoal = markers.some((m) => m.pin);
  const other = hasGoal || objective !== "" ? companion(yaw, markers.filter((m) => !m.pin), span) : nearestToCenter(yaw, markers, win);
  return other?.glyph === "?" ? other : null;
}

/**
 * A legenda fixa sob a bússola: uma linha de `width` colunas, centrada, ou duas quando o `?` não cabe junto da
 * missão (a segunda é a do `?`, inteira). Cada linha tem sempre `width` colunas; as linhas vêm separadas por `\n`.
 * Ela diz sempre o que a missão pede (o marcador com `pin`), e a missão vem sempre primeiro e inteira.
 * 1. Com objetivo: `! Odila · 90 m` quando ele está dentro de `win` rad do centro; fora, com a seta pro
 *    lado da virada (`< ! Odila · 90 m`, `! Odila · 90 m >`) e seta dupla (`<<` / `>>`) além de
 *    `CAPTION_BEHIND`. Depois dela vai um segundo sinal (`companion`): o `?` mais perto do centro da faixa de
 *    `span` rad (o que a faixa destaca com `[?]`; ver `compassMarks`) ou, sem `?` na faixa, o mais perto em metros,
 *    com nome, distância e a seta da virada (fora da faixa, em palavras: `vire à esquerda`). Cabendo, na mesma linha
 *    (`! Odila · 90 m >   ·   [?] Cabana do Eremita · 126 m >`); senão, em linha própria, sem cortar o nome. Um
 *    `o` ou `$` que não cabe na linha da missão fica de fora.
 * 2. Sem alvo mas com missão ativa (`objective`, o texto dela): o texto, e o segundo sinal junto como acima.
 *    Sem missão nenhuma: o sinal mais perto do centro, dentro de `win` (empate: o mais perto em metros).
 * 3. Sem nada disso, só espaços (o tamanho fixo mantém a caixa do HUD parada).
 * O nome do `?` só é abreviado (com reticências) numa largura em que nem a linha própria o comporta.
 */
export function compassCaption(yaw: number, width: number, markers: readonly Marker[], win = CAPTION_WINDOW, objective = "", span = COMPASS_SPAN): string {
  const goal = markers.filter((m) => m.pin).sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity))[0];
  let text = "";
  let pool: readonly Marker[] = markers;
  if (goal) {
    text = arrowed(captionBody(goal), wrapAngle(goal.yaw - yaw), win);
    pool = markers.filter((m) => !m.pin);
  } else if (objective !== "") {
    // missão sem alvo no mundo (caçar, juntar): a legenda diz o que ela pede, em texto, e não um sinal qualquer
    text = objective;
  }
  const lines: string[] = [];
  if (text !== "") {
    const other = companion(yaw, pool, span);
    const joined = other && secondPart(yaw, other, win, span, width - text.length - CAPTION_SEP.length, false);
    if (other && joined) text += CAPTION_SEP + joined;
    else if (other?.glyph === "?") {
      const own = secondPart(yaw, other, win, span, width);
      lines.push(text.slice(0, width));
      if (own) lines.push(own);
      text = "";
    }
  } else {
    const near = nearestToCenter(yaw, markers, win);
    if (near) text = captionBody(near);
  }
  if (text !== "" || lines.length === 0) lines.push(text.slice(0, width));
  return lines
    .map((l) => {
      const left = Math.floor((width - l.length) / 2);
      return " ".repeat(left) + l + " ".repeat(width - left - l.length);
    })
    .join("\n");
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

/** Uma caixa do HUD em pixels. */
export type Box = { left: number; top: number; w: number; h: number };

/** A janela do meio da tela que o aviso `[E]` nunca cobre: a peça com que se interage está sempre ali (Lúcia, rodada 16). */
export const CENTER_CLEAR = { w: 0.3, h: 0.4 } as const;

/** Linhas de célula entre o aviso e a borda de baixo da tela: na mesma linha das barras de vida e de munição. */
export const PROMPT_ROWS_FROM_BOTTOM = 1;

/** As caixas `a` e `b` se tocam (encostar não conta). */
export const overlaps = (a: Box, b: Box): boolean => a.left < b.left + b.w && b.left < a.left + a.w && a.top < b.top + b.h && b.top < a.top + a.h;

/** A janela livre do meio de uma tela `W` × `H` (`CENTER_CLEAR`). */
export const centerWindow = (W: number, H: number): Box => ({
  left: (W * (1 - CENTER_CLEAR.w)) / 2,
  top: (H * (1 - CENTER_CLEAR.h)) / 2,
  w: W * CENTER_CLEAR.w,
  h: H * CENTER_CLEAR.h,
});

/**
 * Onde cai o aviso `[E] …` (caixa de `w` × `h` px, numa grade de células `cw` × `ch`): centrado, numa faixa fixa
 * no pé da tela (a linha das barras de baixo), e, se uma das caixas de `others` (vida, munição) estiver no caminho
 * porque a tela é estreita, uma linha de célula acima até sair dela. Nunca entra na janela do meio.
 */
export function promptBox(W: number, H: number, cw: number, ch: number, w: number, h: number, others: readonly Box[]): Box {
  const clear = centerWindow(W, H);
  const box: Box = { left: Math.max(0, Math.min(W - w, snapCenter(W, w, cw))), top: H - PROMPT_ROWS_FROM_BOTTOM * ch - h, w, h };
  while (others.some((o) => overlaps(box, o)) && box.top - ch >= clear.top + clear.h) box.top -= ch;
  return box;
}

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

/** Quem aparece pelo nome num texto e como se apresenta na primeira vez (`Dago` → `Dago, o mineiro da Mina Velha`). */
export type Intro = { name: string; full: string };

const WORD_CHAR = "[\\p{L}\\p{N}]";

/**
 * Apresenta cada pessoa de `intros` na PRIMEIRA vez que ela aparece em `text`: o nome vira `full`, entre vírgulas
 * (a de depois só entra se o texto não segue com pontuação). `seen` guarda quem já foi apresentado e passa de um
 * texto pro seguinte, então a segunda menção, no mesmo painel, fica só no nome.
 */
export function introduceNames(text: string, intros: readonly Intro[], seen: Set<string>): string {
  let out = text;
  for (const { name, full } of intros) {
    if (seen.has(name)) continue;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = new RegExp(`(?<!${WORD_CHAR})${esc}(?!${WORD_CHAR})`, "u").exec(out);
    if (!m) continue;
    seen.add(name);
    const end = m.index + name.length;
    const next = out.charAt(end);
    const tail = /[,.;:!?)]/.test(next) || next === "" ? "" : ",";
    out = out.slice(0, m.index) + full + tail + out.slice(end);
  }
  return out;
}

/** Quebra `text` em linhas de até `width` colunas (contando o recuo), cada uma começando com `indent` espaços. */
export function wrapText(text: string, width: number, indent = 0): string {
  const room = Math.max(8, width - indent);
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line !== "" && line.length + 1 + w.length > room) {
      lines.push(line);
      line = w;
    } else line = line === "" ? w : `${line} ${w}`;
  }
  if (line !== "") lines.push(line);
  return lines.map((l) => " ".repeat(indent) + l).join("\n");
}

/**
 * A linha de ação do esmagão em preparo (`dist` = metros do jogador ao centro do golpe, `r` = raio do anel):
 * dentro do anel manda sair; fora, manda ficar fora. O golpe acerta quem está a `r` m ou menos e no chão.
 */
export function slamLine(dist: number, r: number): string {
  return dist <= r ? "SAIA DO ANEL VERMELHO" : "FORA DO ANEL · FIQUE FORA";
}
