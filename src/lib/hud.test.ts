import { describe, expect, it } from "vitest";
import { gridFor } from "../render/ascii";
import { bendFor, limbAngles, limbTip } from "../render/crossbow";
import { wingPose } from "../render/dragonModel";
import { createDragon, radiusAt, SPINE_N, spineAt, spineRadius } from "./dragon";
import { buildLut, CHARSET, edgeGlyph } from "./glyphs";
import { growlLine, growlMix, GROWL_BEHIND_PAN, COMPASS_SPAN, introduceNames, slamLine, wrapText, CAPTION_BEHIND, CAPTION_SIDE_WINDOW, CAPTION_WINDOW, TALLY_SHOW_TOTAL_AT, TARGET_NAME_RADIUS, MARKER_LABEL, bar, cardinalOf, compass, compassCaption, compassFocus, compassMarks, FOCUS_GLYPH, MARK_MERGE_COLS, CENTER_CLEAR, centerWindow, overlaps, promptBox, PROMPT_ROWS_FROM_BOTTOM, type Box, howlLine, howlMix, listRow, num, snapCenter, snapUp, tally, targetName, wrapList, yawTo, type Marker } from "./hud";
import { finds } from "./world/finds";
import { PLACES } from "./world/layout";
import { DRAGON_KINDS, dragonName, kindFor } from "./kinds";

describe("bar", () => {
  it("desenha a fração com largura fixa", () => {
    expect(bar(0.5, 10)).toBe("[#####.....]");
    expect(bar(1, 4)).toBe("[####]");
    expect(bar(0, 4)).toBe("[....]");
  });

  it("corta fora de 0..1 e aguenta NaN", () => {
    expect(bar(-2, 4)).toBe("[....]");
    expect(bar(7, 4)).toBe("[####]");
    expect(bar(Number.NaN, 4)).toBe("[....]");
  });

  it("só fica vazia com zero: um fio de vida ainda aparece", () => {
    expect(bar(0.001, 20)).toBe(`[#${".".repeat(19)}]`);
  });
});

describe("gridFor", () => {
  it("célula 3:5 — full hd com glifo de 16px", () => {
    expect(gridFor(1920, 1080, 16)).toEqual({ cols: 200, rows: 67 });
    expect(gridFor(1920, 1080, 12)).toEqual({ cols: 266, rows: 90 });
  });

  it("glifo maior, menos células; nunca degenera", () => {
    const small = gridFor(1280, 720, 12);
    const big = gridFor(1280, 720, 24);
    expect(big.cols).toBeLessThan(small.cols);
    expect(big.rows).toBeLessThan(small.rows);
    expect(gridFor(1, 1, 32)).toEqual({ cols: 8, rows: 4 });
  });
});

describe("glifos", () => {
  it("são os 95 ASCII imprimíveis, sem repetição", () => {
    expect(CHARSET).toHaveLength(95);
    expect(new Set(CHARSET).size).toBe(95);
    expect(CHARSET[0]).toBe(" ");
    expect(CHARSET[94]).toBe("~");
  });

  it("a tabela vai do glifo mais vazio ao mais cheio, sem nunca perder tinta", () => {
    const inks = [0, 50, 10, 90, 30, 30, 100, 70];
    const lut = buildLut(inks);
    expect(lut).toHaveLength(256);
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(6);
    for (let i = 1; i < lut.length; i++) expect(inks[lut[i]]).toBeGreaterThanOrEqual(inks[lut[i - 1]]);
    // todo nível de tinta distinto aparece
    expect(new Set([...lut].map((g) => inks[g]))).toEqual(new Set(inks));
  });

  it("tabela aguenta glifos todos iguais e lista vazia", () => {
    expect(new Set(buildLut([5, 5, 5])).size).toBe(1);
    expect(buildLut([])).toHaveLength(256);
  });

  it("o traço de contorno é perpendicular ao gradiente", () => {
    expect(edgeGlyph(1, 0)).toBe("|");
    expect(edgeGlyph(-1, 0)).toBe("|");
    expect(edgeGlyph(0, 1)).toBe("-");
    expect(edgeGlyph(0, -1)).toBe("-");
    expect(edgeGlyph(1, 1)).toBe("\\"); // mais claro em cima à direita
    expect(edgeGlyph(-1, -1)).toBe("\\");
    expect(edgeGlyph(1, -1)).toBe("/");
    expect(edgeGlyph(-1, 1)).toBe("/");
  });
});

describe("arco da besta", () => {
  it("armar curva o arco: as pontas recuam e se aproximam", () => {
    const loose = limbTip(bendFor(0));
    const drawn = limbTip(bendFor(1));
    expect(drawn.z).toBeGreaterThan(loose.z); // +Z é pra trás
    expect(drawn.x).toBeLessThan(loose.x);
    expect(drawn.x).toBeGreaterThan(0.4); // continua um arco largo
  });

  it("a curvatura cresce com a recarga e é cortada em 0..1", () => {
    expect(bendFor(0.5)).toBeGreaterThan(bendFor(0));
    expect(bendFor(1)).toBeGreaterThan(bendFor(0.5));
    expect(bendFor(-3)).toBe(bendFor(0));
    expect(bendFor(9)).toBe(bendFor(1));
  });

  it("o último segmento recurva: dobra menos que o do meio", () => {
    const [a, b, c] = limbAngles(0.4);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(b);
  });
});

describe("linhagens", () => {
  it("cada rodada tem um dragão de nome próprio; depois do último o ciclo recomeça numerado", () => {
    const names = Array.from({ length: DRAGON_KINDS.length * 2 }, (_, i) => dragonName(i + 1));
    expect(new Set(names).size).toBe(names.length);
    expect(dragonName(1)).toBe(DRAGON_KINDS[0].name);
    expect(dragonName(DRAGON_KINDS.length + 1)).toBe(`${DRAGON_KINDS[0].name} II`);
    expect(kindFor(DRAGON_KINDS.length + 1)).toBe(DRAGON_KINDS[0]);
  });

  it("aguenta rodada fora do esperado", () => {
    expect(kindFor(0)).toBe(DRAGON_KINDS[0]);
    expect(kindFor(-4)).toBe(DRAGON_KINDS[0]);
    expect(dragonName(DRAGON_KINDS.length * 40)).toContain("+");
  });
});

describe("corpo contínuo do dragão", () => {
  it("a curva passa por todas as vértebras e fica nas pontas fora do intervalo", () => {
    const { spine } = createDragon();
    spine.forEach((v, i) => (v.y += Math.sin(i) * 2)); // tira da linha reta
    for (let i = 0; i < SPINE_N; i++) {
      const p = spineAt(spine, i);
      expect(p.x).toBeCloseTo(spine[i].x, 9);
      expect(p.y).toBeCloseTo(spine[i].y, 9);
      expect(p.z).toBeCloseTo(spine[i].z, 9);
    }
    expect(spineAt(spine, -5)).toEqual(spineAt(spine, 0));
    expect(spineAt(spine, 999)).toEqual(spineAt(spine, SPINE_N - 1));
  });

  it("numa espinha reta, o meio do caminho é o ponto médio", () => {
    const { spine } = createDragon();
    const mid = spineAt(spine, 6.5);
    expect(mid.z).toBeCloseTo((spine[6].z + spine[7].z) / 2, 9);
    expect(mid.x).toBeCloseTo(spine[6].x, 9);
  });

  it("o raio contínuo casa com o das vértebras e não sai da faixa entre vizinhas", () => {
    for (let i = 0; i < SPINE_N; i++) expect(radiusAt(i)).toBeCloseTo(spineRadius(i), 9);
    for (let t = 0; t < SPINE_N - 1; t += 0.13) {
      const lo = Math.min(spineRadius(Math.floor(t)), spineRadius(Math.floor(t) + 1));
      const hi = Math.max(spineRadius(Math.floor(t)), spineRadius(Math.floor(t) + 1));
      expect(radiusAt(t)).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(radiusAt(t)).toBeLessThanOrEqual(hi + 1e-9);
    }
    expect(radiusAt(-1)).toBe(spineRadius(0));
    expect(radiusAt(99)).toBe(spineRadius(SPINE_N - 1));
  });
});

describe("asa do dragão", () => {
  const span = (flap: number, fold: number) => Math.max(...wingPose(flap, fold).tips.map((t) => t.x));

  it("aberta é larga; recolher encolhe a envergadura e leva as pontas pra trás", () => {
    expect(span(0, 0)).toBeGreaterThan(9);
    expect(span(0, 1)).toBeLessThan(span(0, 0) * 0.6);
    const open = wingPose(0, 0).tips[0];
    const shut = wingPose(0, 1).tips[0];
    expect(shut.z).toBeLessThan(open.z);
  });

  it("bater pra cima sobe a ponta mais do que o cotovelo", () => {
    const flat = wingPose(0, 0);
    const up = wingPose(0.6, 0);
    const rise = (a: { y: number }, b: { y: number }) => b.y - a.y;
    expect(rise(flat.elbow, up.elbow)).toBeGreaterThan(0);
    expect(rise(flat.tips[0], up.tips[0])).toBeGreaterThan(rise(flat.elbow, up.elbow));
  });

  it("os ossos não esticam: comprimentos iguais em qualquer pose", () => {
    const a = wingPose(0, 0);
    for (const [flap, fold] of [[0.7, 0], [-0.4, 0.5], [0.2, 1], [0, 3]]) {
      const b = wingPose(flap, fold);
      expect(b.elbow.distanceTo(b.shoulder)).toBeCloseTo(a.elbow.distanceTo(a.shoulder), 9);
      expect(b.wrist.distanceTo(b.elbow)).toBeCloseTo(a.wrist.distanceTo(a.elbow), 9);
      b.tips.forEach((t, i) => expect(t.distanceTo(b.wrist)).toBeCloseTo(a.tips[i].distanceTo(a.wrist), 9));
    }
  });
});

describe("bússola", () => {
  it("olhando pro norte, o N fica no meio e o L à direita", () => {
    const s = compass(0, 41, Math.PI, []);
    expect(s[20]).toBe("N");
    expect(s.indexOf("L")).toBeGreaterThan(30);
    expect(s.indexOf("O")).toBeLessThan(10);
  });

  it("marcador do que está à frente cai no meio; atrás, some", () => {
    const ahead = yawTo(0, 0, 0, -50);
    const behind = yawTo(0, 0, 0, 50);
    expect(compass(0, 41, Math.PI / 2, [{ yaw: ahead, glyph: "@" }])[20]).toBe("@");
    expect(compass(0, 41, Math.PI / 2, [{ yaw: behind, glyph: "@" }])).not.toContain("@");
    // virado pro leste, o lugar ao norte fica à esquerda
    const east = yawTo(0, 0, 50, 0);
    expect(compass(east, 41, Math.PI, [{ yaw: ahead, glyph: "@" }]).indexOf("@")).toBeLessThan(20);
  });
});

describe("marcadores da bússola", () => {
  const ahead = yawTo(0, 0, 0, -50);
  const left = yawTo(0, 0, -50, 0);
  const right = yawTo(0, 0, 50, 0);

  it("mesma largura da faixa de cima, marcador na coluna do rumo", () => {
    const s = compassMarks(0, 41, Math.PI / 2, [{ yaw: ahead, glyph: "?" }]);
    expect(s).toHaveLength(41);
    expect(s[20]).toBe("?");
    expect(s.trim()).toBe("?");
  });

  it("fora da faixa: sem `pin` some; com `pin` gruda na ponta do lado certo, com seta", () => {
    expect(compassMarks(0, 41, Math.PI / 2, [{ yaw: left, glyph: "o" }]).trim()).toBe("");
    expect(compassMarks(0, 41, Math.PI / 2, [{ yaw: left, glyph: "!", pin: true }]).startsWith("< !")).toBe(true);
    expect(compassMarks(0, 41, Math.PI / 2, [{ yaw: right, glyph: "!", pin: true }]).endsWith("! >")).toBe(true);
  });

  it("na mesma coluna, o marcador com `pin` vence, venha antes ou depois", () => {
    const a = compassMarks(0, 41, Math.PI / 2, [{ yaw: ahead, glyph: "!", pin: true }, { yaw: ahead, glyph: "o" }]);
    const b = compassMarks(0, 41, Math.PI / 2, [{ yaw: ahead, glyph: "o" }, { yaw: ahead, glyph: "!", pin: true }]);
    expect(a[20]).toBe("!");
    expect(b[20]).toBe("!");
  });

  it("sinais a 2 colunas entram (um espaço entre eles); colados, o de menor prioridade sai uma coluna", () => {
    const step = Math.PI / 2 / 40; // uma coluna
    const two = compassMarks(0, 41, Math.PI / 2, [
      { yaw: ahead, glyph: "?" },
      { yaw: ahead + step * 2, glyph: "o" },
    ]);
    expect(two.indexOf("?")).toBe(20);
    expect(Math.abs(two.indexOf("o") - two.indexOf("?"))).toBe(2);
  });
});

describe("seta de sinal na borda", () => {
  const left = yawTo(0, 0, -50, 0);
  const right = yawTo(0, 0, 50, 0);

  it("a seta fica separada do sinal e a faixa mantém a largura", () => {
    const l = compassMarks(0, 41, Math.PI / 2, [{ yaw: left, glyph: "!", pin: true }]);
    const r = compassMarks(0, 41, Math.PI / 2, [{ yaw: right, glyph: "!", pin: true }]);
    expect(l.trimEnd()).toBe("< !");
    expect(r.trimStart()).toBe("! >");
    expect(l).toHaveLength(41);
    expect(r).toHaveLength(41);
  });
});

describe("sinais nunca colados", () => {
  const W = 41;
  const SPAN = Math.PI / 2;
  const step = SPAN / (W - 1); // uma coluna
  const ahead = 0; // yaw 0 olhando: o rumo no centro (coluna 20)
  const at = (cols: number): number => ahead - cols * step; // `cols` colunas à direita do centro
  const noneAdjacent = (s: string): boolean => !/\S\S/.test(s);

  it("dois em colunas vizinhas: o de menor prioridade se afasta uma coluna", () => {
    const s = compassMarks(0, W, SPAN, [
      { yaw: at(0), glyph: "o" },
      { yaw: at(1), glyph: "!", pin: true },
    ]);
    expect(s.indexOf("!")).toBe(21); // o `!` fica onde está
    expect(s.indexOf("o")).toBe(19); // o `o` sai pra esquerda, longe do `!`
    expect(noneAdjacent(s)).toBe(true);
  });

  it("a ordem dos marcadores na lista não muda o resultado", () => {
    const a: Marker = { yaw: at(0), glyph: "o" };
    const b: Marker = { yaw: at(1), glyph: "?" };
    expect(compassMarks(0, W, SPAN, [a, b])).toBe(compassMarks(0, W, SPAN, [b, a]));
  });

  it("prioridade: ! vence ? vence $ vence o", () => {
    for (const [hi, lo] of [["?", "o"], ["$", "o"], ["?", "$"]]) {
      const s = compassMarks(0, W, SPAN, [{ yaw: at(0), glyph: lo }, { yaw: at(1), glyph: hi }]);
      expect(s.indexOf(hi)).toBe(21);
      expect(s.indexOf(lo)).toBe(19);
    }
  });

  it("três em colunas vizinhas: sobra um espaço entre todos e o de maior prioridade não se mexe", () => {
    const s = compassMarks(0, W, SPAN, [
      { yaw: at(-1), glyph: "o" },
      { yaw: at(0), glyph: "!", pin: true },
      { yaw: at(1), glyph: "o" },
    ]);
    expect(s.indexOf("!")).toBe(20);
    expect(s.replace(/ /g, "")).toBe("o!o");
    expect(noneAdjacent(s)).toBe(true);
  });

  it("três vizinhos de prioridades diferentes: o que não cabe fica de fora, nunca colado", () => {
    const s = compassMarks(0, W, SPAN, [
      { yaw: at(-1), glyph: "o" },
      { yaw: at(0), glyph: "?" },
      { yaw: at(1), glyph: "$" },
    ]);
    expect(noneAdjacent(s)).toBe(true);
    expect(s.indexOf("?")).toBe(20);
    expect(s).toContain("$");
  });

  it("na mesma coluna só um fica", () => {
    const s = compassMarks(0, W, SPAN, [{ yaw: at(0), glyph: "o" }, { yaw: at(0), glyph: "?" }]);
    expect(s.replace(/ /g, "")).toBe("?");
  });

  it("na borda direita da faixa: sem sair dela e sem colar na seta", () => {
    // alvo fora da faixa à direita: `! >`; um `o` logo antes do `!` tem de ficar a 2 colunas ou mais
    const right = -Math.PI; // bem atrás/à direita, fora da faixa
    const s = compassMarks(0, W, SPAN, [
      { yaw: right, glyph: "!", pin: true },
      { yaw: at(19), glyph: "o" }, // última coluna da faixa (coluna 39 de 41)
      { yaw: at(20), glyph: "o" },
    ]);
    expect(s).toHaveLength(W);
    expect(s.trimEnd().endsWith("! >")).toBe(true);
    expect(noneAdjacent(s)).toBe(true);
    expect(s.indexOf("!")).toBe(W - 3);
  });

  it("na borda esquerda: `< !` e um sinal que cairia colado é deslocado ou some, sem sair da faixa", () => {
    const left = Math.PI * 0.9;
    const s = compassMarks(0, W, SPAN, [
      { yaw: left, glyph: "!", pin: true },
      { yaw: at(-20), glyph: "o" }, // coluna 0
      { yaw: at(-19), glyph: "o" }, // coluna 1
      { yaw: at(-17), glyph: "?" }, // coluna 3, colada no `!` da coluna 2
    ]);
    expect(s).toHaveLength(W);
    expect(s.startsWith("< !")).toBe(true);
    expect(noneAdjacent(s)).toBe(true);
  });

  it("um sinal dentro da faixa colado na ponta da faixa não passa dela", () => {
    const s = compassMarks(0, W, SPAN, [{ yaw: at(20), glyph: "?" }, { yaw: at(19), glyph: "o" }]);
    expect(s).toHaveLength(W);
    expect(s[W - 1]).toBe("?");
    expect(s[W - 2]).toBe(" ");
  });
});

describe("marcadores do mesmo sinal a menos de duas colunas viram um só", () => {
  const W = 41;
  const SPAN = Math.PI / 2;
  const step = SPAN / (W - 1);
  const at = (cols: number): number => -cols * step; // `cols` colunas à direita do centro (coluna 20)
  const q = (cols: number, name = "x"): Marker => ({ yaw: at(cols), glyph: "?", name, dist: 100 });

  it("a régua é de duas colunas", () => {
    expect(MARK_MERGE_COLS).toBe(2);
  });

  it("três `?` na mesma borda (colunas 37, 38 e 39) saem como `?3`, não como três sinais coladas", () => {
    const s = compassMarks(0, W, SPAN, [q(17), q(18), q(19)]);
    expect(s.trim()).toBe("?3");
    expect(s.match(/\?/gu)).toHaveLength(1);
  });

  it("dois na mesma coluna e dois em colunas vizinhas contam, e ninguém some sem aviso", () => {
    expect(compassMarks(0, W, SPAN, [q(5), q(5)]).trim()).toBe("?2");
    expect(compassMarks(0, W, SPAN, [q(5), q(6)]).trim()).toBe("?2");
    expect(compassMarks(0, W, SPAN, [q(5), q(6), q(6), q(5)]).trim()).toBe("?4");
  });

  it("a duas colunas de distância eles seguem separados (um espaço entre os dois)", () => {
    const s = compassMarks(0, W, SPAN, [q(5), q(7)]);
    expect(s.trim()).toBe("? ?");
    expect(s.indexOf("?", s.indexOf("?") + 1) - s.indexOf("?")).toBe(2);
  });

  it("junta em cadeia: 3 vizinhos de um em um viram um só mesmo com 2 colunas entre as pontas", () => {
    expect(compassMarks(0, W, SPAN, [q(2), q(3), q(4)]).trim()).toBe("?3");
  });

  it("o `?` em foco que junta outros sai como `[?3]` e a legenda segue falando dele", () => {
    const marks = [q(0, "Cabana do Ermitão Mudo"), q(1, "Outro"), q(-1, "Mais um")];
    const focus = compassFocus(0, marks, undefined, "Cace lobos.");
    expect(focus).not.toBeNull();
    const row = compassMarks(0, W, SPAN, marks, focus);
    expect(row.trim()).toBe("[?3]");
    expect(row).toHaveLength(W);
    expect(compassCaption(0, 61, marks, undefined, "Cace lobos.")).toContain(`${FOCUS_GLYPH} ${focus?.name}`);
  });

  it("o foco sozinho segue `[?]` e os outros, longe, seguem simples", () => {
    const marks = [q(0, "Foco"), q(10, "Longe")];
    const row = compassMarks(0, W, SPAN, marks, marks[0]);
    expect(row).toMatch(/ \[\?\] /u);
    expect(row.match(/\?/gu)).toHaveLength(2);
    expect(row).not.toMatch(/\d/u);
  });

  it("sinais diferentes não se juntam, e o `!` (pin) fica de fora da contagem", () => {
    const s = compassMarks(0, W, SPAN, [q(0), { yaw: at(0), glyph: "!", pin: true }, { yaw: at(1), glyph: "o" }]);
    expect(s.replace(/ /g, "")).toContain("!");
    expect(s).not.toMatch(/\d/u);
  });

  it("o contador não cola em outro sinal e a linha tem sempre a largura da faixa", () => {
    const row = compassMarks(0, W, SPAN, [q(-19), q(-18), q(-17), { yaw: at(-14), glyph: "o" }, { yaw: at(19), glyph: "!", pin: true }]);
    expect(row).toHaveLength(W);
    expect(row).not.toMatch(/\S\S\S\S/u);
    expect(row).toMatch(/^ *\?3 +o /u);
  });

  it("propriedade: com marcadores soltos (varios `?` espalhados) a soma das contagens mostradas é a de marcadores que cabem na faixa", () => {
    // 1 a 6 `?`, rumos sorteados de uma semente fixa: nenhum some sem virar contagem
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let run = 0; run < 200; run++) {
      const n = 1 + Math.floor(rnd() * 6);
      const marks = Array.from({ length: n }, () => q(Math.floor(rnd() * 41) - 20));
      const row = compassMarks(0, W, SPAN, marks);
      let shown = 0;
      for (const m of row.matchAll(/\?(\d*)/gu)) shown += m[1] === "" ? 1 : Number(m[1]);
      // um grupo pode ficar sem lugar (a vizinhança toda ocupada), mas nunca mostra mais do que existe
      expect(shown).toBeLessThanOrEqual(n);
      expect(shown).toBeGreaterThan(0);
      expect(row).toHaveLength(W);
    }
  });
});

describe("o aviso [E] não tapa a peça do meio da tela", () => {
  // tamanhos do HUD de verdade: célula de ~9 × 18 px, caixa de 15 px de fonte com 3 + 9 px de margem
  const cell = (W: number, H: number): { cw: number; ch: number } => {
    const { cols, rows } = gridFor(W, H, 18);
    return { cw: W / cols, ch: H / rows };
  };
  const SCREENS: readonly [number, number][] = [[1280, 720], [1920, 1080], [1024, 768], [800, 600], [390, 844], [844, 390]];
  /** O texto mais comprido que o jogo põe no aviso: o do santuário, com "[E] ". */
  const LONGEST = "[E] beber da água do santuário: encher os frascos, até 3 (1/3)";
  const sizeOf = (text: string, cw: number, ch: number, W: number): { w: number; h: number } => {
    const maxCols = Math.min(text.length, 70, Math.floor((W - 18) / 9)); // `max-width: min(70ch, 100vw)` do CSS: quebra em vez de crescer
    const lines = Math.ceil(text.length / maxCols);
    return { w: Math.ceil((maxCols * 9 + 18) / cw) * cw, h: Math.ceil((lines * 19.5 + 6) / ch) * ch };
  };

  it("a janela livre é de 30% da largura por 40% da altura, centrada", () => {
    expect(CENTER_CLEAR).toEqual({ w: 0.3, h: 0.4 });
    const c = centerWindow(1000, 500);
    expect(c).toEqual({ left: 350, top: 150, w: 300, h: 200 });
  });

  it("em toda tela, com o texto mais longo ou o mais curto, o aviso não entra na janela livre e fica dentro da tela", () => {
    for (const [W, H] of SCREENS) {
      const { cw, ch } = cell(W, H);
      for (const text of ["[E] falar com Odila", LONGEST]) {
        const { w, h } = sizeOf(text, cw, ch, W);
        // as barras de baixo no lugar delas (vida à esquerda, munição à direita)
        const others: Box[] = [
          { left: 2 * cw, top: H - ch - 3 * ch, w: 24 * cw, h: 3 * ch },
          { left: W - 2 * cw - 26 * cw, top: H - ch - 4 * ch, w: 26 * cw, h: 4 * ch },
        ];
        const b = promptBox(W, H, cw, ch, w, h, others);
        expect(overlaps(b, centerWindow(W, H)), `${W}x${H} ${text}`).toBe(false);
        expect(b.top, `${W}x${H}`).toBeGreaterThanOrEqual(0);
        expect(b.top + b.h, `${W}x${H}`).toBeLessThanOrEqual(H);
        expect(b.left, `${W}x${H}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("numa tela larga ele fica no pé, centrado, na linha das barras e sem tocar nelas", () => {
    const W = 1280;
    const H = 720;
    const { cw, ch } = cell(W, H);
    const { w, h } = sizeOf(LONGEST, cw, ch, W);
    const others: Box[] = [
      { left: 2 * cw, top: H - ch - 2 * ch, w: 22 * cw, h: 2 * ch },
      { left: W - 2 * cw - 25 * cw, top: H - ch - 3 * ch, w: 25 * cw, h: 3 * ch },
    ];
    const b = promptBox(W, H, cw, ch, w, h, others);
    expect(b.top + b.h).toBeCloseTo(H - PROMPT_ROWS_FROM_BOTTOM * ch, 6);
    expect(Math.abs(b.left + b.w / 2 - W / 2)).toBeLessThanOrEqual(cw);
    for (const o of others) expect(overlaps(b, o)).toBe(false);
  });

  it("numa tela estreita, onde as barras de baixo bateriam nele, sobe uma linha por vez até sair delas, sem passar do meio", () => {
    const W = 600;
    const H = 800;
    const { cw, ch } = cell(W, H);
    const w = 40 * cw;
    const h = ch;
    const wide: Box = { left: 0, top: H - 6 * ch, w: W, h: 5 * ch };
    const b = promptBox(W, H, cw, ch, w, h, [wide]);
    expect(overlaps(b, wide)).toBe(false);
    expect(b.top).toBeLessThan(wide.top);
    expect(overlaps(b, centerWindow(W, H))).toBe(false);
    // e se nem subindo cabe, para antes da janela livre (nunca em cima da peça)
    const everything: Box = { left: 0, top: 0, w: W, h: H };
    expect(overlaps(promptBox(W, H, cw, ch, w, h, [everything]), centerWindow(W, H))).toBe(false);
  });

  it("antes (62% da altura) caía na janela livre: a régua pega o defeito", () => {
    const W = 1280;
    const H = 720;
    const { ch } = cell(W, H);
    const old: Box = { left: 480, top: Math.round((H * 0.62) / ch) * ch, w: 300, h: 2 * ch };
    expect(overlaps(old, centerWindow(W, H))).toBe(true);
  });
});

describe("nome do destino da missão", () => {
  const spots = [
    { name: "Túmulo de Ossofundo", x: -215, z: 60 },
    { name: "Odila", x: -50, z: 140 },
    { name: "Vau do Corvo", x: -55, z: 150 },
  ];

  it("coordenadas de um ponto com nome dão o nome dele", () => {
    expect(targetName({ x: -215, z: 60 }, spots, "A Linhagem da Cinza")).toBe("Túmulo de Ossofundo");
    expect(targetName({ x: -50, z: 140 }, spots, "A Linhagem da Cinza")).toBe("Odila");
  });

  it("o mais perto vence, dentro do raio", () => {
    expect(TARGET_NAME_RADIUS).toBe(12);
    expect(targetName({ x: -54, z: 146 }, spots, "x")).toBe("Vau do Corvo"); // ~4 m do Vau, ~7 m de Odila
    expect(targetName({ x: -51, z: 143 }, spots, "x")).toBe("Odila"); // ~3 m de Odila, ~8 m do Vau
  });

  it("até o raio entra; além dele cai no título da missão", () => {
    expect(targetName({ x: -215 + 12, z: 60 }, spots, "Peles pro inverno")).toBe("Túmulo de Ossofundo");
    expect(targetName({ x: -215 + 12.5, z: 60 }, spots, "Peles pro inverno")).toBe("Peles pro inverno");
  });

  it("sem pontos, o título", () => {
    expect(targetName({ x: 0, z: 0 }, [], "O selo roubado")).toBe("O selo roubado");
  });
});

describe("legenda da bússola", () => {
  const W = 63;
  const at = (deg: number): number => (-deg * Math.PI) / 180; // graus à direita do olhar (yaw 0)
  const tumulo: Marker = { yaw: 0, glyph: "!", name: "Túmulo do Vigia", dist: 120 };

  it("sinal no centro: `<sinal> <nome> · <distância> m`, centrado na largura da bússola", () => {
    const s = compassCaption(0, W, [tumulo]);
    expect(s.trim()).toBe("! Túmulo do Vigia · 120 m");
    expect(s).toHaveLength(W);
    expect(s.length - s.trimStart().length).toBe(Math.floor((W - s.trim().length) / 2));
  });

  it("a distância sai em metros inteiros", () => {
    expect(compassCaption(0, W, [{ ...tumulo, dist: 119.6 }]).trim()).toBe("! Túmulo do Vigia · 120 m");
  });

  it("janela angular: dentro de ±12° entra, fora não", () => {
    expect(CAPTION_WINDOW).toBeCloseTo((12 * Math.PI) / 180, 12);
    expect(compassCaption(0, W, [{ ...tumulo, yaw: at(11.9) }]).trim()).not.toBe("");
    expect(compassCaption(0, W, [{ ...tumulo, yaw: at(-11.9) }]).trim()).not.toBe("");
    expect(compassCaption(0, W, [{ ...tumulo, yaw: at(12.5) }]).trim()).toBe("");
    expect(compassCaption(0, W, [{ ...tumulo, yaw: at(-12.5) }]).trim()).toBe("");
  });

  it("a janela vale em volta do olhar, não do norte", () => {
    const east = yawTo(0, 0, 50, 0);
    expect(compassCaption(east, W, [{ ...tumulo, yaw: east }]).trim()).not.toBe("");
    expect(compassCaption(east, W, [tumulo]).trim()).toBe("");
  });

  it("nenhum sinal na janela: a linha fica vazia (só espaços, mesma largura)", () => {
    expect(compassCaption(0, W, [])).toBe(" ".repeat(W));
    expect(compassCaption(0, W, [{ ...tumulo, yaw: Math.PI }])).toBe(" ".repeat(W));
  });

  it("dois na janela: ganha o mais perto do centro", () => {
    const a: Marker = { yaw: at(8), glyph: "o", name: "Lago Espelho", dist: 10 };
    const b: Marker = { yaw: at(-3), glyph: "o", name: "Mina Velha", dist: 300 };
    expect(compassCaption(0, W, [a, b]).trim()).toBe("o Mina Velha · 300 m");
    expect(compassCaption(0, W, [b, a]).trim()).toBe("o Mina Velha · 300 m");
  });

  it("empate no rumo: ganha o mais perto em distância", () => {
    const far: Marker = { yaw: at(5), glyph: "o", name: "Forte Quebrado", dist: 200 };
    const near: Marker = { yaw: at(5), glyph: "?", dist: 90 };
    expect(compassCaption(0, W, [far, near]).trim()).toBe("[?] lugar por descobrir · 90 m");
    expect(compassCaption(0, W, [near, far]).trim()).toBe("[?] lugar por descobrir · 90 m");
  });

  it("sem nome, usa o rótulo do tipo (o da legenda da pausa)", () => {
    expect(compassCaption(0, W, [{ yaw: 0, glyph: "?", dist: 40 }]).trim()).toBe(`[?] ${MARKER_LABEL["?"]} · 40 m`);
    expect(compassCaption(0, W, [{ yaw: 0, glyph: "$", dist: 7 }]).trim()).toBe("$ seu ouro · 7 m");
  });

  it("nome comprido é cortado na largura, sem estourar a caixa", () => {
    const s = compassCaption(0, 20, [{ yaw: 0, glyph: "o", name: "Acampamento dos Caçadores", dist: 500 }]);
    expect(s).toHaveLength(20);
  });

  describe("objetivo fora da janela", () => {
    const goal = (deg: number, name: string, dist: number): Marker => ({ yaw: (-deg * Math.PI) / 180, glyph: "!", pin: true, name, dist });

    it("à esquerda: `< ! nome · distância m`; à direita: `! nome · distância m >`", () => {
      expect(compassCaption(0, W, [goal(-60, "Túmulo de Ossofundo", 477)]).trim()).toBe("< ! Túmulo de Ossofundo · 477 m");
      expect(compassCaption(0, W, [goal(60, "Odila", 9)]).trim()).toBe("! Odila · 9 m >");
    });

    it("atrás (mais de 120° do centro): seta dupla", () => {
      expect(CAPTION_BEHIND).toBeCloseTo((120 * Math.PI) / 180, 12);
      expect(compassCaption(0, W, [goal(-150, "Odila", 90)]).trim()).toBe("<< ! Odila · 90 m");
      expect(compassCaption(0, W, [goal(150, "Odila", 90)]).trim()).toBe("! Odila · 90 m >>");
      expect(compassCaption(0, W, [goal(-119, "Odila", 90)]).trim()).toBe("< ! Odila · 90 m");
    });

    it("a missão manda na legenda: outro sinal no centro não a troca", () => {
      const vau: Marker = { yaw: (-5 * Math.PI) / 180, glyph: "o", name: "Vau do Corvo", dist: 20 };
      // o `o` está a 5° (dentro da janela): a legenda segue dizendo o objetivo, com a seta
      expect(compassCaption(0, 40, [goal(-90, "Odila", 90), vau]).trim()).toBe("< ! Odila · 90 m");
      expect(compassCaption(0, 40, [vau, goal(90, "Odila", 90)]).trim()).toBe("! Odila · 90 m >");
    });

    it("objetivo no centro com outro sinal fora da janela: só a missão", () => {
      // (um `o`: o `?` agora entra de qualquer ponto da faixa visível, ver "o `?` mais perto do centro")
      const longe: Marker = { yaw: (-40 * Math.PI) / 180, glyph: "o", name: "Lago Espelho", dist: 50 };
      expect(compassCaption(0, W, [goal(2, "Odila", 90), longe]).trim()).toBe("! Odila · 90 m");
    });

    it("objetivo fora e um sinal bem no centro: as duas partes, se couberem", () => {
      expect(CAPTION_SIDE_WINDOW).toBeCloseTo((7 * Math.PI) / 180, 12);
      const novo: Marker = { yaw: (-3 * Math.PI) / 180, glyph: "?", dist: 126 };
      const s = compassCaption(0, W, [goal(-60, "Túmulo de Ossofundo", 214), novo]);
      // a missão com o `?` não cabem juntos em 63 colunas: o `?` desce pra linha própria, inteiro
      const [missao, bola] = s.split("\n");
      expect(missao.trim()).toBe("< ! Túmulo de Ossofundo · 214 m");
      expect(bola.trim()).toBe("[?] lugar por descobrir · 126 m");
      expect(missao).toHaveLength(W);
      expect(bola).toHaveLength(W);
      // com largura sobrando, as duas partes ficam na mesma linha
      expect(compassCaption(0, 80, [goal(-60, "Túmulo de Ossofundo", 214), novo]).trim()).toBe("< ! Túmulo de Ossofundo · 214 m   ·   [?] lugar por descobrir · 126 m");
    });

    it("se as duas partes não cabem inteiras, só a missão", () => {
      const acamp: Marker = { yaw: 0, glyph: "o", name: "Acampamento dos Caçadores", dist: 120 };
      const s = compassCaption(0, 50, [goal(-60, "Túmulo de Ossofundo", 214), acamp]);
      expect(s.trim()).toBe("< ! Túmulo de Ossofundo · 214 m");
      expect(s).toHaveLength(50);
    });

    // as regras antigas (rodada 14) valiam pra qualquer sinal; agora só o `o` e o `$` seguem a janela de ±7°:
    // o `?` entra de qualquer ponto da faixa visível (ver "o `?` mais perto do centro", abaixo)
    it("um `o` ou `$` só entra na legenda dentro de ±7° (cerca de 3 colunas)", () => {
      const fora: Marker = { yaw: (-9 * Math.PI) / 180, glyph: "o", name: "Vau do Corvo", dist: 126 };
      expect(compassCaption(0, W, [goal(60, "Odila", 9), fora]).trim()).toBe("! Odila · 9 m >");
      const dentro: Marker = { ...fora, yaw: (-6 * Math.PI) / 180 };
      expect(compassCaption(0, W, [goal(60, "Odila", 9), dentro]).trim()).toBe("! Odila · 9 m >   ·   o Vau do Corvo · 126 m");
    });

    it("objetivo a poucos metros (na fala): a missão segue na legenda, não o `?` do centro", () => {
      const perto = goal(-40, "Odila", 2);
      const novo: Marker = { yaw: 0, glyph: "?", dist: 126 };
      expect(compassCaption(0, W, [perto, novo]).trim()).toBe("< ! Odila · 2 m   ·   [?] lugar por descobrir · 126 m");
      // largura de 30: o `?` não cabe junto, desce pra própria linha (e aí só o nome encolhe)
      const [missao, bola] = compassCaption(0, 30, [perto, novo]).split("\n");
      expect(missao.trim()).toBe("< ! Odila · 2 m");
      expect(bola.trim()).toMatch(/^\[\?\] lugar por desc.*… · 126 m$/u);
    });

    it("missão sem alvo no mundo: a legenda diz o texto dela, não um sinal qualquer", () => {
      const novo: Marker = { yaw: 0, glyph: "?", dist: 126 };
      const s = compassCaption(0, 45, [novo], undefined, "Fale com Odila, a anciã, no Vau do Corvo.");
      // a missão cabe sozinha em 45 colunas; o `?` fica na linha de baixo
      const [missao, bola] = s.split("\n");
      expect(missao.trim()).toBe("Fale com Odila, a anciã, no Vau do Corvo.");
      expect(bola.trim()).toBe("[?] lugar por descobrir · 126 m");
      expect(missao).toHaveLength(45);
      // largura sobrando: o sinal do centro vai junto, depois da missão
      expect(compassCaption(0, 70, [novo], undefined, "Cace lobos nas matas: 3/5 peles.").trim()).toBe("Cace lobos nas matas: 3/5 peles.   ·   [?] lugar por descobrir · 126 m");
    });

    it("um `?` revelado pela marca diz o que é e a distância, depois da missão", () => {
      const rastro: Marker = { yaw: (-2 * Math.PI) / 180, glyph: "?", name: "rastro do batedor", dist: 140 };
      expect(compassCaption(0, W, [goal(60, "Odila", 90), rastro]).trim()).toBe("! Odila · 90 m >   ·   [?] rastro do batedor · 140 m");
      // só ele e missão sem alvo
      expect(compassCaption(0, W, [rastro], undefined, "Cace lobos.").trim()).toBe("Cace lobos.   ·   [?] rastro do batedor · 140 m");
    });

    describe("o `?` mais perto do centro, depois da missão", () => {
      const q = (deg: number, name: string | undefined, dist: number): Marker => ({ yaw: (-deg * Math.PI) / 180, glyph: "?", name, dist });
      const base = goal(-60, "Túmulo de Ossofundo", 131);

      it("COMPASS_SPAN é a faixa da bússola (135°) e a legenda a usa por padrão", () => {
        expect(COMPASS_SPAN).toBeCloseTo((135 * Math.PI) / 180, 12);
      });

      it("a missão vem primeiro e inteira; o `?` do centro depois, com nome, distância e a seta da virada", () => {
        const s = compassCaption(0, 80, [base, q(30, "Cabana do Eremita", 126)]);
        expect(s.trim()).toBe("< ! Túmulo de Ossofundo · 131 m   ·   [?] Cabana do Eremita · 126 m >");
        expect(s).toHaveLength(80);
      });

      it("no centro (dentro da janela): sem seta; atrás: seta dupla", () => {
        expect(compassCaption(0, 80, [base, q(5, "Cabana do Eremita", 126)]).trim()).toBe("< ! Túmulo de Ossofundo · 131 m   ·   [?] Cabana do Eremita · 126 m");
        // atrás (fora da faixa): sem `?` na faixa pra ligar, a legenda diz em palavras, na linha própria
        const [, atras] = compassCaption(0, 80, [base, q(-150, "Cabana do Eremita", 126)]).split("\n");
        expect(atras.trim()).toBe("[?] Cabana do Eremita · 126 m · atrás de você");
      });

      it("de vários `?` na faixa, o mais perto do centro (não o mais perto em metros)", () => {
        const s = compassCaption(0, 90, [base, q(-40, "Perto em metros", 20), q(20, "Perto do centro", 300), q(-55, "Na ponta", 90)]);
        expect(s.trim()).toContain("[?] Perto do centro · 300 m >");
        expect(s).not.toContain("Perto em metros");
      });

      it("nenhum `?` na faixa visível: o mais perto em metros, e a legenda diz pra que lado virar", () => {
        // a faixa é ±67,5°: 100° e -130° estão fora dela, então não há `?` na faixa pra ligar ao texto
        const missao = "< ! Túmulo de Ossofundo · 131 m";
        const [l1, l2] = compassCaption(0, 60, [base, q(100, "Longe de vista", 300), q(-130, "Atrás da esquerda", 140)]).split("\n");
        expect(l1.trim()).toBe(missao);
        expect(l2.trim()).toBe("[?] Atrás da esquerda · 140 m · atrás de você");
        expect(compassCaption(0, 90, [base, q(100, "Longe de vista", 90), q(-130, "Atrás da esquerda", 140)]).trim()).toContain("[?] Longe de vista · 90 m · vire à direita");
        expect(compassCaption(0, 90, [base, q(-100, "Longe de vista", 90)]).trim()).toContain("[?] Longe de vista · 90 m · vire à esquerda");
      });

      it("sem espaço pras palavras da virada, a seta", () => {
        const [, l2] = compassCaption(0, 40, [base, q(100, "Longe de vista", 90)]).split("\n");
        expect(l2.trim()).toBe("[?] Longe de vista · 90 m >");
      });

      it("sem nome (lugar por descobrir): o rótulo do tipo", () => {
        expect(compassCaption(0, 80, [base, q(3, undefined, 126)]).trim()).toBe(`< ! Túmulo de Ossofundo · 131 m   ·   [?] ${MARKER_LABEL["?"]} · 126 m`);
      });

      it("não cabendo junto da missão, o `?` desce pra linha própria com o nome inteiro", () => {
        const [l1, l2, l3] = compassCaption(0, 61, [base, q(3, "Cabana do Ermitão Mudo", 126)]).split("\n");
        expect(l1.trim()).toBe("< ! Túmulo de Ossofundo · 131 m");
        expect(l2.trim()).toBe("[?] Cabana do Ermitão Mudo · 126 m");
        expect(l3).toBeUndefined();
        expect(l1).toHaveLength(61);
        expect(l2).toHaveLength(61);
      });

      it("a largura nunca é estourada e a missão nunca é cortada, em qualquer largura", () => {
        const marks = [base, q(3, "Cabana do Ermitão Mudo", 126)];
        for (let w = 31; w <= 90; w++) {
          const lines = compassCaption(0, w, marks).split("\n");
          expect(lines.length).toBeLessThanOrEqual(2);
          for (const l of lines) expect(l).toHaveLength(w);
          expect(lines[0].trim().startsWith("< ! Túmulo de Ossofundo · 131 m")).toBe(true);
        }
      });

      it("só abrevia o nome do `?` onde nem a linha própria o comporta (largura mínima de 20)", () => {
        const lines = compassCaption(0, 40, [base, q(3, "Cabana do Ermitão Mudo", 126)]).split("\n");
        expect(lines[1].trim()).toBe("[?] Cabana do Ermitão Mudo · 126 m");
        const [, estreita] = compassCaption(0, 30, [base, q(3, "Cabana do Ermitão Mudo", 126)]).split("\n");
        expect(estreita).toHaveLength(30);
        expect(estreita.trim()).toMatch(/^\[\?\] Cabana do.*… · 126 m$/u);
      });

      it("sobrando menos de 8 letras do nome, o `?` não entra", () => {
        // largura 16: a linha própria pede 12 fora o nome e sobram 3 letras: não entra
        const s = compassCaption(0, 16, [base, q(3, "Cabana do Eremita", 126)]);
        expect(s.split("\n")).toHaveLength(1);
      });

      it("missão sem alvo no mundo: o texto dela, e o `?` depois se couber", () => {
        expect(compassCaption(0, 80, [q(30, "Cabana do Eremita", 126)], undefined, "Cace lobos nas matas.").trim()).toBe("Cace lobos nas matas.   ·   [?] Cabana do Eremita · 126 m >");
      });

      it("sem missão nenhuma a legenda segue só com o que está no centro", () => {
        expect(compassCaption(0, 80, [q(30, "Cabana do Eremita", 126)])).toBe(" ".repeat(80));
      });

      it("o `?` ganha do `o` do centro (é o que a legenda tem de ensinar)", () => {
        const vau: Marker = { yaw: 0, glyph: "o", name: "Vau do Corvo", dist: 20 };
        expect(compassCaption(0, 80, [base, vau, q(30, "Cabana do Eremita", 126)]).trim()).toContain("[?] Cabana do Eremita");
      });
    });

    it("sem objetivo ativo: o sinal do centro aparece como antes", () => {
      const vau: Marker = { yaw: (-5 * Math.PI) / 180, glyph: "o", name: "Vau do Corvo", dist: 20 };
      expect(compassCaption(0, W, [vau]).trim()).toBe("o Vau do Corvo · 20 m");
    });

    it("objetivo na janela: sem seta", () => {
      expect(compassCaption(0, W, [goal(4, "Odila", 90)]).trim()).toBe("! Odila · 90 m");
    });

    it("sem objetivo ativo e nada na janela: linha vazia", () => {
      expect(compassCaption(0, W, [{ yaw: (-90 * Math.PI) / 180, glyph: "o", name: "Lago Espelho", dist: 130 }])).toBe(" ".repeat(W));
    });

    it("centrada e do tamanho da faixa", () => {
      const s = compassCaption(0, W, [goal(60, "Odila", 9)]);
      expect(s).toHaveLength(W);
      expect(s.length - s.trimStart().length).toBe(Math.floor((W - s.trim().length) / 2));
    });
  });
});

describe("legenda da bússola: qual `?` é qual", () => {
  const cols = 61;
  const q = (deg: number, name: string | undefined, dist: number): Marker => ({ yaw: (-deg * Math.PI) / 180, glyph: "?", name, dist });
  const goal = (deg: number, name: string, dist: number): Marker => ({ yaw: (-deg * Math.PI) / 180, glyph: "!", pin: true, name, dist });
  const tumulo = goal(-60, "Túmulo de Ossofundo", 131);
  /** Os nomes de lugares e achados do jogo, mais o rótulo do marco de batedor (`marco (estátua)`, ver worldMain). */
  const names = [...PLACES.map((p) => p.name), ...finds().map((f) => f.name), "marco (moledro)", "marco (estátua)"];
  const longest = names.reduce((a, b) => (b.length > a.length ? b : a));

  it("o nome mais comprido do jogo está na lista (a trava abaixo vale pro pior caso)", () => {
    expect(longest.length).toBeGreaterThanOrEqual(30);
  });

  it("com três `?` na faixa, só o mais perto do centro sai entre colchetes, e a legenda começa com o mesmo sinal", () => {
    const marks = [q(-40, "Perto em metros", 20), q(5, "Perto do centro", 300), q(50, "Na ponta", 90)];
    const focus = compassFocus(0, marks, undefined, "Cace lobos.");
    expect(focus?.name).toBe("Perto do centro");
    const row = compassMarks(0, cols, COMPASS_SPAN, marks, focus);
    expect(row.match(/\?/gu)).toHaveLength(3);
    expect(row.match(/\[\?\]/gu)).toHaveLength(1);
    // um espaço de cada lado dos colchetes
    expect(row).toMatch(/ \[\?\] /u);
    expect(row).toHaveLength(cols);
    const caption = compassCaption(0, cols, marks, undefined, "Cace lobos.");
    expect(caption.trim()).toContain(`${FOCUS_GLYPH} Perto do centro · 300 m`);
    // a coluna do `[?]` da faixa é a do `?` simples que ele substituiria
    expect(row.indexOf("[?]") + 1).toBe(compassMarks(0, cols, COMPASS_SPAN, [marks[1]]).indexOf("?"));
  });

  it("sem destaque pedido, a faixa fica como antes (todos simples)", () => {
    expect(compassMarks(0, cols, COMPASS_SPAN, [q(5, undefined, 10)])).not.toContain("[");
  });

  it("o foco é sempre o `?` de que a legenda fala (missão, sem missão, ou nenhum)", () => {
    const perto = q(2, "Perto", 100);
    const longe = q(-50, "Longe", 40);
    expect(compassFocus(0, [perto, longe], undefined, "Cace lobos.")).toBe(perto);
    expect(compassFocus(0, [tumulo, longe, perto])).toBe(perto);
    // sem missão: só o `?` dentro da janela de ±12° ganha legenda
    expect(compassFocus(0, [perto, longe])).toBe(perto);
    expect(compassFocus(0, [longe])).toBeNull();
    // sem `?`: nenhum foco
    expect(compassFocus(0, [tumulo, { yaw: 0, glyph: "o", name: "Vau", dist: 5 }])).toBeNull();
    expect(compassFocus(0, [], undefined, "Cace lobos.")).toBeNull();
  });

  it("nenhum `?` na faixa: o foco é o mais perto em metros, que não tem sinal na faixa (a legenda diz o lado)", () => {
    const fora = q(100, "Cabana do Carvoeiro", 435);
    const focus = compassFocus(0, [fora, q(-130, "Outra", 900)], undefined, "Cace lobos.");
    expect(focus).toBe(fora);
    expect(compassMarks(0, cols, COMPASS_SPAN, [fora], focus)).not.toContain("?");
    expect(compassCaption(0, cols, [fora], undefined, "Cace lobos.")).toContain("[?] Cabana do Carvoeiro · 435 m · vire à direita");
  });

  it("sem espaço pros colchetes (um `!` colado), o `?` fica simples mas a faixa nunca estoura", () => {
    const pin = goal(0, "Odila", 9);
    const colado = q(-2.2, "Ao lado", 50); // a 1 coluna do `!`
    const row = compassMarks(0, cols, COMPASS_SPAN, [pin, colado], colado);
    expect(row).toHaveLength(cols);
    expect(row).toContain("!");
    expect(row).not.toContain("[?]");
  });

  it("colchetes nunca colam em outro sinal", () => {
    const row = compassMarks(0, cols, COMPASS_SPAN, [q(0, "A", 10), q(4.5, "B", 20), q(9, "C", 30), q(-4.5, "D", 40)], q(0, "A", 10));
    expect(row).not.toMatch(/\][^ ]/u);
    expect(row).not.toMatch(/[^ ]\[/u);
  });

  describe("o nome do `?` sai inteiro (largura da bússola: 61 colunas)", () => {
    const ok = (s: string): void => {
      const lines = s.split("\n");
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const l of lines) expect(l).toHaveLength(cols);
      expect(s).not.toContain("…");
    };

    it("o nome mais comprido, com missão e `?` no centro, em qualquer rumo da faixa", () => {
      for (let deg = -67; deg <= 67; deg += 3) {
        const s = compassCaption(0, cols, [tumulo, q(deg, longest, 435)]);
        ok(s);
        expect(s).toContain(`${FOCUS_GLYPH} ${longest} · 435 m`);
        expect(s.trim().startsWith("< ! Túmulo de Ossofundo · 131 m")).toBe(true);
      }
    });

    it("o nome mais comprido fora da faixa (a legenda diz o lado) e atrás de você", () => {
      for (const deg of [-170, -120, -80, 80, 120, 170]) {
        const s = compassCaption(0, cols, [tumulo, q(deg, longest, 4350)]);
        ok(s);
        expect(s).toContain(`${FOCUS_GLYPH} ${longest} · 4350 m`);
      }
    });

    it("todos os nomes do jogo, com a pior distância e a pior missão", () => {
      for (const name of names) {
        for (const goalName of ["Acampamento dos Caçadores", "Túmulo de Ossofundo"]) {
          ok(compassCaption(0, cols, [goal(-170, goalName, 4350), q(75, name, 4350)]));
          ok(compassCaption(0, cols, [goal(170, goalName, 4350), q(-5, name, 4350)]));
        }
        ok(compassCaption(0, cols, [q(0, name, 435)], undefined, "Fale com Odila, a anciã, no Vau do Corvo."));
        ok(compassCaption(0, cols, [q(0, name, 435)]));
      }
    });

    it("missão + `o` no centro + três `?` na mesma legenda: a missão fica inteira e só um `?` é nomeado", () => {
      const vau: Marker = { yaw: 0, glyph: "o", name: "Vau do Corvo", dist: 20 };
      const s = compassCaption(0, cols, [tumulo, vau, q(-40, "A", 20), q(5, longest, 435), q(50, "C", 90)]);
      ok(s);
      expect(s.match(/\[\?\]/gu)).toHaveLength(1);
      expect(s).toContain(`${FOCUS_GLYPH} ${longest}`);
      expect(s.trim().startsWith("< ! Túmulo de Ossofundo · 131 m")).toBe(true);
    });

    it("a missão ativa em texto (sem alvo) também deixa o `?` inteiro", () => {
      ok(compassCaption(0, cols, [q(10, longest, 435)], undefined, "Cace lobos nas matas: 3/5 peles."));
    });
  });
});

describe("contagem de colecionáveis no diário", () => {
  const convite = "nenhum ainda. olhe o chão pelo caminho";

  it("zero: só o convite, sem número", () => {
    const t = tally(0, 144, convite);
    expect(t).toBe(convite);
    expect(t).not.toMatch(/\d/);
  });

  it("de 1 em diante com total grande: só quantos achou, sem o total", () => {
    expect(tally(1, 144, convite)).toBe("1");
    expect(tally(3, 144, convite)).toBe("3");
    expect(tally(TALLY_SHOW_TOTAL_AT - 1, 144, convite)).toBe("99");
  });

  it("depois de 100 achados o total vira meta", () => {
    expect(tally(100, 144, convite)).toBe("100 de 144");
    expect(tally(103, 144, convite)).toBe("103 de 144");
  });

  it("total pequeno nunca é muro: aparece desde o primeiro", () => {
    expect(tally(2, 21, convite)).toBe("2 de 21");
    expect(tally(0, 21, convite)).toBe(convite);
  });
});

describe("linha de lista do diário", () => {
  it("cabendo, fica numa linha só", () => {
    expect(listRow("lugares descobertos", "6 de 10")).toBe("  lugares descobertos   6 de 10");
  });

  it("não cabendo, o valor desce inteiro pra baixo do rótulo, recuado (nada de palavra solta)", () => {
    const row = listRow("marcos de beira de vale lidos", "nenhum ainda. olhe nos vales com calma e atenção ao redor");
    const lines = row.split("\n");
    expect(lines[0]).toBe("  marcos de beira de vale lidos");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(58);
    for (const l of lines.slice(1)) expect(l.startsWith("      ")).toBe(true);
  });

  it("os convites do diário cabem em até uma linha de valor, sem quebra", () => {
    for (const [label, v] of [
      ["lugares descobertos", "nenhum ainda. siga a estrada"],
      ["achados fora da estrada", "nenhum ainda. saia da estrada"],
      ["marcos de beira de vale lidos", "nenhum ainda. olhe nos vales"],
      ["miúdos pegos pelo caminho", "nenhum ainda. olhe o chão"],
    ] as const) {
      const lines = listRow(label, v).split("\n");
      expect(lines.length).toBeLessThanOrEqual(2);
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(58);
    }
  });
});

describe("números e grade do HUD", () => {
  it("vírgula decimal e sem zero sobrando", () => {
    expect(num(0.75)).toBe("0,75");
    expect(num(2.5)).toBe("2,5");
    expect(num(3)).toBe("3");
    expect(num(1.004)).toBe("1");
    expect(num(12.345, 1)).toBe("12,3");
  });

  it("caixa presa à grade: tamanho pra cima, centro num múltiplo da célula", () => {
    expect(snapUp(100, 6.4)).toBeCloseTo(102.4);
    expect(snapUp(64, 6.4)).toBeCloseTo(64);
    const x = snapCenter(1280, 102.4, 6.4);
    expect(x / 6.4).toBeCloseTo(Math.round(x / 6.4));
    expect(Math.abs(x + 51.2 - 640)).toBeLessThanOrEqual(3.2 + 1e-9);
  });
});

describe("wrapList", () => {
  it("quebra a legenda antes de passar da largura, sem partir um item", () => {
    const out = wrapList(["S  Estrada do Sul", "V  Vau do Corvo", "E  Encruzilhada", "P  Pedras de Pé"], 40);
    const lines = out.split("\n");
    expect(lines).toEqual(["S  Estrada do Sul   V  Vau do Corvo", "E  Encruzilhada   P  Pedras de Pé"]);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(40);
  });
  it("item maior que a largura fica sozinho na linha; lista vazia dá texto vazio", () => {
    expect(wrapList(["abcdefghij", "k"], 5)).toBe("abcdefghij\nk");
    expect(wrapList([], 10)).toBe("");
  });
});

describe("pontos cardeais do uivo", () => {
  it("norte é −z, leste é +x; os oito pontos de 45° em 45°", () => {
    expect(cardinalOf(0, -10)).toBe("norte");
    expect(cardinalOf(10, -10)).toBe("nordeste");
    expect(cardinalOf(10, 0)).toBe("leste");
    expect(cardinalOf(10, 10)).toBe("sudeste");
    expect(cardinalOf(0, 10)).toBe("sul");
    expect(cardinalOf(-10, 10)).toBe("sudoeste");
    expect(cardinalOf(-10, 0)).toBe("oeste");
    expect(cardinalOf(-10, -10)).toBe("noroeste");
    expect(cardinalOf(1, -10)).toBe("norte"); // 5,7° é do norte
  });

  // yaw 0 olha pro norte (-z); virar à esquerda faz o yaw crescer (convenção da bússola)
  const EAST = -Math.PI / 2; // olhando pro leste
  const me = { x: 0, z: 0 };

  it("o uivo é relativo a quem ouve: frente (±30°), esquerda, direita e atrás, com a seta da bússola", () => {
    const east = { x: 40, z: 0 };
    expect(howlLine(me, EAST, east)).toBe("um uivo, à frente"); // olhando pro leste, o leste está à frente
    expect(howlLine(me, 0, east)).toBe("um uivo, à direita >"); // olhando pro norte, o leste está à direita
    expect(howlLine(me, Math.PI, east)).toBe("< um uivo, à esquerda"); // olhando pro sul, o leste está à esquerda
    expect(howlLine(me, Math.PI / 2, { x: 40, z: 2 })).toMatch(/atrás/); // olhando pro oeste, o leste está atrás
  });

  it("atrás tem seta dupla pro lado mais curto de virar", () => {
    // olhando pro norte, um uivo ao sul-sudeste (160° pra direita) e ao sul-sudoeste (160° pra esquerda)
    const a = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180) * 50, z: -Math.cos((deg * Math.PI) / 180) * 50 });
    expect(howlLine(me, 0, a(160))).toBe("um uivo, atrás >>");
    expect(howlLine(me, 0, a(-160))).toBe("<< um uivo, atrás");
  });

  it("os limites dos setores: 30° é frente, 31° já é lado; 120° é lado, 121° já é atrás", () => {
    const a = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180) * 50, z: -Math.cos((deg * Math.PI) / 180) * 50 }); // deg à direita
    expect(howlLine(me, 0, a(29.9))).toBe("um uivo, à frente");
    expect(howlLine(me, 0, a(31))).toBe("um uivo, à direita >");
    expect(howlLine(me, 0, a(-31))).toBe("< um uivo, à esquerda");
    expect(howlLine(me, 0, a(119))).toBe("um uivo, à direita >");
    expect(howlLine(me, 0, a(121))).toBe("um uivo, atrás >>");
    expect(howlLine(me, 0, a(-121))).toBe("<< um uivo, atrás");
  });

  it("a linha depende do olhar, não do mundo: a mesma matilha muda de lado ao virar", () => {
    const at = { x: -50, z: 8 }; // a oeste
    expect(howlLine({ x: 5, z: 5 }, 0, at)).toBe("< um uivo, à esquerda");
    expect(howlLine({ x: 5, z: 5 }, Math.PI, at)).toBe("um uivo, à direita >");
  });

  it("som: o pan segue o lado (esquerda negativo, direita positivo) e atrás é centro e mais baixo", () => {
    const left = howlMix(me, Math.PI, { x: 40, z: 0 }); // leste, olhando pro sul: esquerda
    const right = howlMix(me, 0, { x: 40, z: 0 });
    const front = howlMix(me, EAST, { x: 40, z: 0 });
    const behind = howlMix(me, Math.PI / 2, { x: 40, z: 0 });
    expect(left.pan).toBeCloseTo(-1, 6);
    expect(right.pan).toBeCloseTo(1, 6);
    expect(front.pan).toBeCloseTo(0, 6);
    expect(front.gain).toBe(1);
    expect(Math.abs(behind.pan)).toBeLessThan(1e-6);
    expect(behind.gain).toBeCloseTo(0.55, 6);
    for (const m of [left, right, front, behind]) {
      expect(m.pan).toBeGreaterThanOrEqual(-1);
      expect(m.pan).toBeLessThanOrEqual(1);
      expect(m.gain).toBeGreaterThan(0);
      expect(m.gain).toBeLessThanOrEqual(1);
    }
  });
});

describe("growlMix: o rosnado de trás não é o aviso mais fraco", () => {
  const me = { x: 0, z: 0 };
  // yaw 0 olha pra -z; +x é a direita
  const at = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180) * 12, z: -Math.cos((deg * Math.PI) / 180) * 12 }); // deg à direita
  it("ganho cheio em qualquer rumo, inclusive atrás (o uivo corta pra 55%, o rosnado não)", () => {
    for (let deg = -180; deg <= 180; deg += 15) expect(growlMix(me, 0, at(deg)).gain).toBe(1);
    expect(howlMix(me, 0, at(180)).gain).toBeLessThan(0.6);
  });
  it("à frente e de lado: o mesmo pan do uivo", () => {
    for (const deg of [-90, -45, 0, 30, 90, 119]) expect(growlMix(me, 0, at(deg)).pan).toBeCloseTo(howlMix(me, 0, at(deg)).pan, 9);
  });
  it("atrás nunca fica no centro seco: fica no lado do ombro mais perto, com ao menos GROWL_BEHIND_PAN", () => {
    for (const deg of [125, 150, 170, 179]) expect(growlMix(me, 0, at(deg)).pan).toBeGreaterThanOrEqual(GROWL_BEHIND_PAN);
    for (const deg of [-125, -150, -170, -179]) expect(growlMix(me, 0, at(deg)).pan).toBeLessThanOrEqual(-GROWL_BEHIND_PAN);
    // em cima do eixo de trás não há ombro mais perto: vale a esquerda, como a seta de `growlLine`
    const exact = growlMix(me, 0, { x: 0, z: 12 });
    expect(Math.abs(exact.pan)).toBeCloseTo(GROWL_BEHIND_PAN, 9);
    expect(growlLine(me, 0, { x: 0, z: 12 })).toBe(exact.pan < 0 ? "<< um rosnado, atrás" : "um rosnado, atrás >>");
  });
  it("o lado do pan atrás bate com a seta da linha em todo o semicírculo de trás", () => {
    for (let deg = 121; deg <= 239; deg += 6) {
      const to = at(deg);
      const line = growlLine(me, 0, to) ?? "";
      expect(growlMix(me, 0, to).pan < 0).toBe(line.startsWith("<<"));
    }
  });
  it("pan sempre em -1..1", () => {
    for (let deg = -180; deg <= 180; deg += 5) {
      const { pan } = growlMix(me, 0, at(deg));
      expect(pan).toBeGreaterThanOrEqual(-1);
      expect(pan).toBeLessThanOrEqual(1);
    }
  });
});

describe("apresentar quem a bolsa cita", () => {
  const intros = [
    { name: "Torvo", full: "Torvo, o caçador do Acampamento dos Caçadores" },
    { name: "Sága", full: "Sága, a taverneira de Vau do Corvo" },
    { name: "Dago", full: "Dago, o mineiro da Mina Velha" },
  ];
  it("a primeira menção ganha ofício e lugar, entre vírgulas", () => {
    const seen = new Set<string>();
    expect(introduceNames("Ainda fede a lobo. Torvo paga por cinco.", intros, seen)).toBe("Ainda fede a lobo. Torvo, o caçador do Acampamento dos Caçadores, paga por cinco.");
    expect(introduceNames("Cunhada antes da guarnição. Sága e Dago pagam por ela.", intros, seen)).toBe("Cunhada antes da guarnição. Sága, a taverneira de Vau do Corvo, e Dago, o mineiro da Mina Velha, pagam por ela.");
  });
  it("a segunda menção, em outro texto do mesmo painel, fica só no nome", () => {
    const seen = new Set<string>();
    introduceNames("Torvo paga.", intros, seen);
    expect(introduceNames("Torvo de novo.", intros, seen)).toBe("Torvo de novo.");
  });
  it("sem vírgula dupla com pontuação logo depois; fim de frase fecha com o ponto", () => {
    expect(introduceNames("Para Dago, na mina.", intros, new Set())).toBe("Para Dago, o mineiro da Mina Velha, na mina.");
    expect(introduceNames("Entregue a Dago.", intros, new Set())).toBe("Entregue a Dago, o mineiro da Mina Velha.");
  });
  it("só palavra inteira: um nome dentro de outro não conta", () => {
    expect(introduceNames("Sagacidade e Dagoberto.", intros, new Set())).toBe("Sagacidade e Dagoberto.");
  });
  it("sem ninguém citado, o texto passa igual", () => {
    expect(introduceNames("Cura. É o frasco do besteiro.", intros, new Set())).toBe("Cura. É o frasco do besteiro.");
  });
});

describe("wrapText", () => {
  it("quebra por palavra, com o recuo em toda linha e nenhuma passando da largura", () => {
    const out = wrapText("Cunhada antes da guarnição, Sága e Dago pagam por ela, e caro.", 30, 8);
    for (const l of out.split("\n")) {
      expect(l.startsWith("        ")).toBe(true);
      expect(l.length).toBeLessThanOrEqual(30);
    }
    expect(out.replace(/\n\s+/g, " ").trim()).toBe("Cunhada antes da guarnição, Sága e Dago pagam por ela, e caro.");
  });
  it("texto curto fica numa linha só", () => {
    expect(wrapText("Munição da besta.", 58, 8)).toBe("        Munição da besta.");
  });
});

describe("slamLine: fugir ou ficar", () => {
  it("dentro do anel manda sair; fora, ficar fora", () => {
    expect(slamLine(2, 5)).toBe("SAIA DO ANEL VERMELHO");
    expect(slamLine(5, 5)).toBe("SAIA DO ANEL VERMELHO");
    expect(slamLine(5.1, 5)).toBe("FORA DO ANEL · FIQUE FORA");
  });
});

describe("o rosnado: caça que começa de perto", () => {
  const me = { x: 0, z: 0 };
  // yaw 0 olha pra -z; +x é a direita
  it("lobo à frente (até 30°): sem linha, ele já está na tela", () => {
    expect(growlLine(me, 0, { x: 0, z: -12 })).toBeNull();
    expect(growlLine(me, 0, { x: 5, z: -12 })).toBeNull();
  });
  it("de lado ou atrás: a mesma linha do uivo, com seta, dizendo rosnado", () => {
    expect(growlLine(me, 0, { x: 12, z: 0 })).toBe("um rosnado, à direita >");
    expect(growlLine(me, 0, { x: -12, z: 0 })).toBe("< um rosnado, à esquerda");
    expect(growlLine(me, 0, { x: 2, z: 12 })).toBe("um rosnado, atrás >>");
    expect(growlLine(me, 0, { x: -2, z: 12 })).toBe("<< um rosnado, atrás");
  });
});
