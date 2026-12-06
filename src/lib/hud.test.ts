import { describe, expect, it } from "vitest";
import { gridFor } from "../render/ascii";
import { bendFor, limbAngles, limbTip } from "../render/crossbow";
import { wingPose } from "../render/dragonModel";
import { createDragon, radiusAt, SPINE_N, spineAt, spineRadius } from "./dragon";
import { buildLut, CHARSET, edgeGlyph } from "./glyphs";
import { CAPTION_WINDOW, MARKER_LABEL, bar, compass, compassCaption, compassMarks, num, snapCenter, snapUp, wrapList, yawTo, type Marker } from "./hud";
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

  it("sinais sem `pin` não se amontoam: o que cairia a menos de 3 colunas de outro fica de fora", () => {
    const step = Math.PI / 2 / 40; // uma coluna
    const s = compassMarks(0, 41, Math.PI / 2, [
      { yaw: ahead, glyph: "?" },
      { yaw: ahead + step * 2, glyph: "o" }, // colado: fica de fora
      { yaw: ahead + step * 3, glyph: "o" }, // a 3 colunas: entra
    ]);
    expect(s.replace(/ /g, "")).toBe("o?");
    expect(Math.abs(s.indexOf("o") - s.indexOf("?"))).toBe(3);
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
    expect(compassCaption(0, W, [far, near]).trim()).toBe("? lugar novo · 90 m");
    expect(compassCaption(0, W, [near, far]).trim()).toBe("? lugar novo · 90 m");
  });

  it("sem nome, usa o rótulo do tipo (o da legenda da pausa)", () => {
    expect(compassCaption(0, W, [{ yaw: 0, glyph: "?", dist: 40 }]).trim()).toBe(`? ${MARKER_LABEL["?"]} · 40 m`);
    expect(compassCaption(0, W, [{ yaw: 0, glyph: "$", dist: 7 }]).trim()).toBe("$ seu ouro · 7 m");
  });

  it("nome comprido é cortado na largura, sem estourar a caixa", () => {
    const s = compassCaption(0, 20, [{ yaw: 0, glyph: "o", name: "Acampamento dos Caçadores", dist: 500 }]);
    expect(s).toHaveLength(20);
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
