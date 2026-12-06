import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ROAD_HALF, TRAIL_FIELD, TRAIL_HALF, TRAIL_SEE } from "../lib/world/trails";
import { ACCENT_OUT, COUNTER, DUSK_GRAIN, duskGrainAt, FAR_AIR, NIGHT_POOL, PAPER_SNAP, ROAD_BAND, TWILIGHT, twilightAt } from "./obra";
import { ACCENT_PEAK, accentPeak, ACCENT_CELL, ACCENT_TINT, accentCell, SUN_SHADE, sunLowAt, GROUND_COLOR_ALPHA, stampColorAlpha, SHADE_EDGE, TRAIL_BAND, STEEP, ACCENT_RUN, accentCompact, FAR_AREA, HALO_FRONT, ACCENT_SOLID, AREA_SNAP, CUT_GEO_MATERIAL, HELD_OUT_DAY, HURT_BAND, GROUND_SHADE, PREP_A, PREP_CUTS, PUPPET, contourStep, stampAlpha, FIGURE_GEO_MATERIAL, GEO_ALPHA, GEO_CUTS, GROUND_GEO_MATERIAL, HATCH, HOSTILE_GEO_MATERIAL, TONE_DAY, TONE_NIGHT, toneAt, WATER_GEO_MATERIAL } from "./obra";
import { sunDir } from "../lib/daylight";

/** Um degrau de 8 bits: o alvo de geometria guarda o alfa em 1/255. */
const STEP = 1 / 255;

describe("marcas no alfa do passe de geometria", () => {
  it("cada classe cai dentro da sua faixa, com folga de pelo menos 10 degraus de 8 bits até o corte vizinho", () => {
    const bands: [number, number, number][] = [
      [GEO_ALPHA.water, GEO_CUTS.waterLo, GEO_CUTS.waterHi],
      [GEO_ALPHA.cut, GEO_CUTS.waterHi, GEO_CUTS.cutHi],
      [GEO_ALPHA.figure, GEO_CUTS.cutHi, GEO_CUTS.hostileLo],
      [GEO_ALPHA.hostile, GEO_CUTS.hostileLo, GEO_CUTS.figureHi],
      [GEO_ALPHA.held, GEO_CUTS.figureHi, GEO_CUTS.heldHi],
      [GEO_ALPHA.ground, GEO_CUTS.heldHi, GEO_CUTS.groundHi],
      [1, GEO_CUTS.groundHi, 1 + 10 * STEP], // geometria comum (alfa 1) fica acima do último corte
    ];
    for (const [a, lo, hi] of bands) {
      expect(a - lo).toBeGreaterThanOrEqual(10 * STEP);
      expect(hi - a).toBeGreaterThanOrEqual(10 * STEP);
    }
  });

  it("material de marca escreve o alfa cru: transparente, sem mistura e num passe só (sem isso a marca some calada)", () => {
    const marks: [THREE.Material, number][] = [
      [WATER_GEO_MATERIAL, GEO_ALPHA.water],
      [FIGURE_GEO_MATERIAL, GEO_ALPHA.figure],
      [HOSTILE_GEO_MATERIAL, GEO_ALPHA.hostile],
    ];
    for (const [m, a] of marks) {
      expect(m.transparent).toBe(true);
      expect(m.blending).toBe(THREE.NoBlending);
      expect(m.forceSinglePass).toBe(true);
      expect(m.opacity).toBe(a);
    }
  });
});

describe("marca do chão (material opaco)", () => {
  it("o relevo é opaco (entra na fila dos opacos, de frente pra trás) e a marca vai escrita no shader de normais do three", () => {
    expect(GROUND_GEO_MATERIAL.transparent).toBe(false);
    const out = stampAlpha(THREE.ShaderLib.normal.fragmentShader, GEO_ALPHA.ground);
    expect(out).toContain(`gl_FragColor.a = ${GEO_ALPHA.ground.toFixed(4)};`);
    expect(out).not.toMatch(/gl_FragColor\.a = 1\.0;/);
    // programa próprio: sem chave, o three reaproveitaria o programa do material de normais comum (alfa 1)
    expect(GROUND_GEO_MATERIAL.customProgramCacheKey()).not.toBe(new THREE.MeshNormalMaterial().customProgramCacheKey());
  });
  it("se o three mudar o shader, a marca falha alto em vez de sumir calada", () => {
    expect(() => stampAlpha("void main() { gl_FragColor = vec4(1.0); }", 0.85)).toThrow();
  });
});

describe("alfa do preparo (zona + marca), lido pelo casamento", () => {
  it("as nove combinações de zona e marca ficam a pelo menos 10 degraus de 8 bits de qualquer corte e não saturam", () => {
    const zones = [PREP_A.far, PREP_A.mid, PREP_A.near];
    const flags = [0, PREP_A.keep, PREP_A.figure];
    const seen = new Set<number>();
    for (const z of zones) {
      for (const f of flags) {
        const a = z + f;
        expect(a).toBeLessThanOrEqual(1 - 10 * STEP);
        expect(a).toBeGreaterThanOrEqual(PREP_A.far / 2 + 10 * STEP); // 0 é água
        for (const c of [PREP_CUTS.mid, PREP_CUTS.near]) expect(Math.abs(a - c)).toBeGreaterThanOrEqual(10 * STEP);
        for (const c of [PREP_CUTS.keep, PREP_CUTS.figure]) expect(Math.abs(f - c)).toBeGreaterThanOrEqual(10 * STEP);
        seen.add(Math.round(a * 255));
      }
    }
    expect(seen.size).toBe(9);
  });

  it("a zona se decide pelos cortes mesmo com a marca somada", () => {
    for (const f of [0, PREP_A.keep, PREP_A.figure]) {
      expect(PREP_A.far + f).toBeLessThan(PREP_CUTS.mid);
      expect(PREP_A.mid + f).toBeGreaterThan(PREP_CUTS.mid);
      expect(PREP_A.mid + f).toBeLessThan(PREP_CUTS.near);
      expect(PREP_A.near + f).toBeGreaterThan(PREP_CUTS.near);
    }
  });
});

describe("miúdo e marco no passe de geometria", () => {
  it("o material de recorte é opaco e só de frente (como a cor), com programa próprio", () => {
    expect(CUT_GEO_MATERIAL.transparent).toBe(false);
    expect(CUT_GEO_MATERIAL.side).toBe(THREE.FrontSide);
    expect(CUT_GEO_MATERIAL.customProgramCacheKey()).not.toBe(GROUND_GEO_MATERIAL.customProgramCacheKey());
  });
});

describe("regra de tom", () => {
  it("o tom por área só vale pra maioria folgada: nem come peça de duas células nem deixa a mancha de uma", () => {
    // vizinhança de 5 × 3 células: uma célula escura sozinha no claro deixa 14/15; uma mancha de 5 deixa 10/15
    expect(14 / 15).toBeGreaterThan(AREA_SNAP);
    expect(10 / 15).toBeGreaterThan(AREA_SNAP);
    // seis células das quinze (duas colunas inteiras) já não são mancha: ficam
    expect(9 / 15).toBeLessThan(AREA_SNAP);
  });
  it("de dia a curva é dura (a faixa de meio-tom é menos de um terço da escala); de noite é larga", () => {
    expect(TONE_DAY.hi - TONE_DAY.lo).toBeLessThan(1 / 3);
    expect(TONE_NIGHT.hi - TONE_NIGHT.lo).toBeGreaterThan(0.8);
    // a faixa do dia fica dentro da da noite: escurecer nunca inverte quem é luz e quem é sombra
    expect(TONE_DAY.lo).toBeGreaterThan(TONE_NIGHT.lo);
    expect(TONE_DAY.hi).toBeLessThan(TONE_NIGHT.hi);
  });
  it("o limiar anda em linha reta com o quanto é dia e não passa das pontas", () => {
    expect(toneAt(TONE_NIGHT.lo, TONE_DAY.lo, 0)).toBe(TONE_NIGHT.lo);
    expect(toneAt(TONE_NIGHT.lo, TONE_DAY.lo, 1)).toBe(TONE_DAY.lo);
    expect(toneAt(TONE_NIGHT.lo, TONE_DAY.lo, 0.5)).toBeCloseTo((TONE_NIGHT.lo + TONE_DAY.lo) / 2, 6);
    expect(toneAt(TONE_NIGHT.hi, TONE_DAY.hi, 7)).toBe(TONE_DAY.hi);
    expect(toneAt(TONE_NIGHT.hi, TONE_DAY.hi, -1)).toBe(TONE_NIGHT.hi);
  });
});

describe("teatro de sombras", () => {
  it("a figura tem detalhe na distância de conversa e é silhueta na de tiro", () => {
    // conversa acontece a uns 2 m; besta, arco e o bote do lobo, a mais de 4
    expect(PUPPET.near).toBeGreaterThanOrEqual(2);
    expect(PUPPET.far).toBeLessThanOrEqual(5);
    expect(PUPPET.far - PUPPET.near).toBeGreaterThanOrEqual(2);
  });
});

describe("sombra no chão", () => {
  it("de perto o chão em sombra é pontilhado de papel sobre tinta: mais claro que a tinta dos objetos, ainda escuro", () => {
    expect(GROUND_SHADE.tone).toBeGreaterThan(0.05); // abaixo disto a rampa não põe marca nenhuma: volta o breu
    expect(GROUND_SHADE.tone).toBeLessThan(0.3); // acima vira grade pesada de "+" e a sombra deixa de ser sombra
    // nem toda célula leva ponto (grade cheia parecia tela de mosquiteiro; metade, chuvisco de TV)
    expect(GROUND_SHADE.fill).toBeGreaterThanOrEqual(0.2);
    expect(GROUND_SHADE.fill).toBeLessThanOrEqual(0.6);
  });

  it("o pontilhado se cruza com a hachura de longe: ele some depois de ela entrar (sem faixa pálida entre os dois)", () => {
    expect(GROUND_SHADE.far).toBeGreaterThanOrEqual(HATCH.near * 0.6 + 6);
    expect(GROUND_SHADE.far).toBeLessThanOrEqual(HATCH.near);
    expect(GROUND_SHADE.far - GROUND_SHADE.near).toBeGreaterThanOrEqual(5);
  });
});

describe("hachura de encosta", () => {
  it("o passo entre curvas de nível é potência de 2 e dobra com a distância: a curva de longe cai em cima de uma de perto", () => {
    let prev = contourStep(HATCH.near * 0.6);
    for (let d = HATCH.near * 0.6; d <= HATCH.far; d *= 1.3) {
      const h = contourStep(d);
      expect(Number.isInteger(Math.log2(h)), `passo ${h} a ${d} m`).toBe(true);
      expect(h).toBeGreaterThanOrEqual(prev);
      // múltiplo do passo de perto: toda curva de longe continua numa curva de perto
      expect((h / prev) % 1).toBe(0);
      prev = h;
    }
  });
  it("na tela a curva fica entre 2,5 e 6 linhas de texto uma da outra, em qualquer distância (45 linhas, 72 graus)", () => {
    const rowsPerRad = 45 / ((72 * Math.PI) / 180);
    for (let d = HATCH.near * 0.6; d <= HATCH.far; d *= 1.17) {
      const rows = (contourStep(d) / d) * rowsPerRad;
      expect(rows, `a ${d.toFixed(0)} m`).toBeGreaterThanOrEqual(2.5);
      expect(rows, `a ${d.toFixed(0)} m`).toBeLessThanOrEqual(6);
    }
  });
});

describe("acento, besta e moldura de dano (rodada 8)", () => {
  it("acento é bloco cheio a partir de metade da célula; abaixo disso só tinge a marca", () => {
    expect(ACCENT_SOLID).toBeGreaterThanOrEqual(0.4);
    expect(ACCENT_SOLID).toBeLessThanOrEqual(0.6);
  });

  it("a besta só sai do passe de cor com dia claro: no crepúsculo, de noite e na cripta (day 0) é desenhada com luz", () => {
    expect(HELD_OUT_DAY).toBeGreaterThanOrEqual(0.45);
    expect(HELD_OUT_DAY).toBeLessThan(0.75);
  });

  it("a faixa de dano tem de 1 a 3 linhas de texto: aviso na borda, não cortina", () => {
    expect(HURT_BAND).toBeGreaterThanOrEqual(1);
    expect(HURT_BAND).toBeLessThanOrEqual(4);
  });


  /** Grade de acento a partir de linhas de texto ("#" = célula de acento). */
  const grid = (rows: string[]) => (x: number, y: number): boolean => rows[y]?.[x] === "#";
  const all = (rows: string[]): boolean[] => rows.flatMap((r, y) => [...r].flatMap((c, x) => (c === "#" ? [accentCompact(grid(rows), x, y)] : [])));

  it("mancha pequena é bloco: olho de 1 a 3 células, brasa de 2 × 2, bloco de 3 × 2", () => {
    for (const rows of [["#"], ["##"], ["###"], ["##", "##"], ["###", "###"]]) expect(all(rows).every(Boolean)).toBe(true);
  });

  it("duas fontes pequenas lado a lado seguem bloco (a janela antiga somava as duas e virava traço)", () => {
    // dois lobos a três colunas um do outro: quatro olhos de 2 células
    const rows = ["##.##...##.##"];
    expect(all(rows).every(Boolean)).toBe(true);
    // e empilhados com uma linha de vão
    expect(all(["##.##", ".....", "##.##"]).every(Boolean)).toBe(true);
  });

  it("risco fino e comprido é traço em qualquer direção; mancha grande também, até no canto", () => {
    expect(all(["#####"]).some(Boolean)).toBe(false);
    expect(all(["#", "#", "#", "#"]).some(Boolean)).toBe(false);
    expect(all(["#...", ".#..", "..#.", "...#"]).some(Boolean)).toBe(false);
    expect(all(["...#", "..#.", ".#..", "#..."]).some(Boolean)).toBe(false);
    // disco de caveira: nem o canto de cima (2 células de largura) vira bloco, porque a coluna desce
    expect(all([".##.", "####", "####", ".##."]).some(Boolean)).toBe(false);
    expect(ACCENT_RUN.w).toBeGreaterThanOrEqual(3); // o olho de lobo de longe, alargado, tem até 3
    expect(ACCENT_RUN.h).toBeLessThanOrEqual(2);
  });
});

describe("aro de longe e tom por área ao longe", () => {
  it("de longe a figura só precisa estar um palmo na frente pra ganhar aro; de perto segue 4%", () => {
    expect(HALO_FRONT.near).toBeCloseTo(0.04, 6);
    // a 30 m: menos de 30 cm (o lobo encostado no tronco ganha aro), mas não zero (o chão à mesma distância não)
    expect(HALO_FRONT.far * 30).toBeLessThan(0.3);
    expect(HALO_FRONT.far).toBeGreaterThan(0.004);
    expect(HALO_FRONT.to).toBeLessThanOrEqual(30);
    expect(HALO_FRONT.from).toBeGreaterThan(PUPPET.far);
  });

  it("paredão: mais íngreme que o corte da hachura comum, com curva de nível desde perto", () => {
    expect(STEEP.lo).toBeLessThan(STEEP.hi);
    expect(STEEP.hi).toBeLessThan(HATCH.flat); // todo paredão já é chão de hachura
    expect(STEEP.near).toBeLessThan(GROUND_SHADE.near); // as curvas entram onde os pontos de sombra ainda existiriam
    expect(STEEP.near).toBeLessThan(HATCH.near);
    // encostado no paredão o passo entre curvas é de um palmo: estrato, não grade
    expect(contourStep(STEEP.near)).toBeLessThanOrEqual(0.25);
  });

  it("trilha no filtro: o miolo é o de trails.ts, tem ≥ 2 colunas até onde começa a rarear, e o campo o alcança", () => {
    expect(TRAIL_BAND.half).toBe(TRAIL_HALF);
    // 1 coluna ≈ 0,016·d m: o miolo inteiro (2 × half) em colunas na distância em que a trilha começa a rarear
    expect((2 * TRAIL_BAND.half) / (0.016 * TRAIL_BAND.far)).toBeGreaterThanOrEqual(2);
    expect(TRAIL_BAND.end).toBeGreaterThan(TRAIL_BAND.far + 8); // rareia aos poucos, não num anel
    // a medida do que se vê conta a trilha a TRAIL_SEE m: o desenho tem de ir bem além disso, inteiro
    expect(TRAIL_BAND.far).toBeGreaterThanOrEqual(3 * TRAIL_SEE);
    expect(TRAIL_BAND.half).toBeLessThan(TRAIL_FIELD.reach / 2);
    expect(TRAIL_BAND.duty).toBeGreaterThan(0.5); // a beira ao sol é mais traço que falha
    expect(TRAIL_BAND.duty).toBeLessThan(1);
  });

  it("o material de cor do relevo grava a marca no alfa, e a troca falha alto se o shader do three mudar", () => {
    const out = stampColorAlpha("void main() {\n\t#include <opaque_fragment>\n\t#include <fog_fragment>\n}");
    expect(out).toContain(`gl_FragColor.a = ${GROUND_COLOR_ALPHA.toFixed(4)};`);
    // depois do include que escreve a cor, antes dos que vêm a seguir (nenhum deles mexe no alfa)
    expect(out.indexOf("opaque_fragment")).toBeLessThan(out.indexOf("gl_FragColor.a"));
    expect(out.indexOf("gl_FragColor.a")).toBeLessThan(out.indexOf("fog_fragment"));
    expect(() => stampColorAlpha("void main() {}")).toThrow();
    // o resto da cena grava 1: o corte do filtro fica no meio
    expect(GROUND_COLOR_ALPHA).toBeLessThan(0.8);
    expect(GROUND_COLOR_ALPHA).toBeGreaterThan(0.2);
    // e o shader de cor de verdade do three ainda tem o include
    expect(THREE.ShaderLib.lambert.fragmentShader).toContain("#include <opaque_fragment>");
  });

  it("ao longe a passagem de janela é uma faixa pontilhada, não uma linha", () => {
    expect(FAR_AREA.blend).toBeGreaterThanOrEqual(0.1);
    expect(FAR_AREA.blend).toBeLessThanOrEqual(0.35);
  });

  it("pontos de sombra só na beira: o anel de leitura fica entre 1 e 4 células, e mais largo que alto", () => {
    expect(SHADE_EDGE.x).toBeGreaterThanOrEqual(1.5);
    expect(SHADE_EDGE.x).toBeLessThanOrEqual(4);
    expect(SHADE_EDGE.y).toBeGreaterThanOrEqual(1);
    expect(SHADE_EDGE.y).toBeLessThan(SHADE_EDGE.x);
  });

  it("ao longe a janela é maior que a de perto (5 × 3) e pede só maioria, menos que o limiar de perto", () => {
    expect((2 * FAR_AREA.rx + 1) * (2 * FAR_AREA.ry + 1)).toBeGreaterThan(15);
    expect(FAR_AREA.snap).toBeGreaterThan(0.5);
    expect(FAR_AREA.snap).toBeLessThan(AREA_SNAP);
  });
});

describe("sombra do sol de verdade na encosta (SUN_SHADE)", () => {
  it("ao meio-dia não há: o sol só conta como baixo depois das 15 h e antes das 9 h", () => {
    for (const h of [9, 9.5, 10, 11, 12, 13, 14, 14.5, 15]) expect(sunLowAt(sunDir(h).y)).toBe(0);
    for (const h of [7.5, 8.5, 15.5, 16.5, 17.5]) expect(sunLowAt(sunDir(h).y)).toBeGreaterThan(0);
  });
  it("entra aos poucos e já está cheia às 16h30 e às 7h30 (os quadros da tarde e da manhã)", () => {
    const k = (h: number): number => Math.min(1, sunLowAt(sunDir(h).y) * SUN_SHADE.ramp);
    expect(k(15.5)).toBeGreaterThan(0);
    expect(k(15.5)).toBeLessThan(0.6);
    expect(k(16.5)).toBe(1);
    expect(k(7.5)).toBe(1);
    let prev = 0;
    for (let h = 14.5; h <= 18; h += 0.25) {
      expect(k(h)).toBeGreaterThanOrEqual(prev);
      prev = k(h);
    }
  });
  it("chão plano nunca leva com o sol acima do horizonte: o corte é abaixo de zero, e só de longe", () => {
    expect(SUN_SHADE.from).toBeLessThan(0);
    expect(SUN_SHADE.full).toBeLessThan(SUN_SHADE.from);
    // de perto as curvas abrem em leque (a mesma razão da hachura só de longe)
    expect(SUN_SHADE.near).toBeGreaterThanOrEqual(40);
  });
});

describe("acento por célula (accentCell, espelho do MATCH)", () => {
  it("franja de brilho (menos de metade da célula) não tinge nada: guarda quanto brilha, abaixo do corte de tinta", () => {
    for (let glow = 0; glow < 12; glow++) {
      expect(accentCell(glow, glow / 24)).toBeLessThan(ACCENT_TINT);
      expect(accentCell(glow, glow / 24)).toBeCloseTo((glow / 24) * ACCENT_CELL.fringe, 10);
    }
  });
  it("metade ou mais de brilho é candidata a bloco", () => {
    for (let glow = 12; glow <= 24; glow++) expect(accentCell(glow, glow / 24)).toBeGreaterThanOrEqual(ACCENT_SOLID);
  });
  it("não há valor entre a franja e o bloco: o aro em acento do golpe armado saiu (rodada 16), a franja mais cheia fica abaixo de ACCENT_TINT", () => {
    expect(accentCell(11, 11 / 24)).toBeLessThan(ACCENT_TINT);
    expect(accentCell(12, 12 / 24)).toBeGreaterThanOrEqual(ACCENT_SOLID);
  });
});

describe("brilho pequeno sem célula dona (accentPeak, espelho do FINAL)", () => {
  const grid = (rows: number[][]) => (x: number, y: number): number => rows[y]?.[x] ?? 0;
  const f = 0.39 * ACCENT_CELL.fringe; // franja com 39% da célula brilhando
  const peaks = (rows: number[][]): number => rows.flatMap((r, y) => r.map((_, x) => accentPeak(grid(rows), x, y))).filter(Boolean).length;
  it("uma franja sozinha é o bloco", () => {
    expect(accentPeak(grid([[0, 0, 0], [0, f, 0], [0, 0, 0]]), 1, 1)).toBe(true);
  });
  it("dividido em duas ou em quatro células iguais: exatamente uma ganha", () => {
    expect(peaks([[0, 0, 0, 0], [0, f, f, 0], [0, 0, 0, 0]])).toBe(1);
    expect(peaks([[0, 0, 0, 0], [0, f, f, 0], [0, f, f, 0], [0, 0, 0, 0]])).toBe(1);
  });
  it("ganha a que mais brilha", () => {
    const g = grid([[0, 0, 0, 0], [0, f * 0.6, f, 0], [0, 0, 0, 0]]);
    expect(accentPeak(g, 2, 1)).toBe(true);
    expect(accentPeak(g, 1, 1)).toBe(false);
  });
  it("encostada em célula cheia não vira bloco (a cheia é a dona)", () => {
    expect(accentPeak(grid([[0, 0, 0], [f, 0.8, 0], [0, 0, 0]]), 0, 1)).toBe(false);
  });
  it("brilho fraco demais (menos de ACCENT_PEAK.min da célula) não vira bloco, e célula cheia nunca é pico", () => {
    expect(accentPeak(grid([[ACCENT_PEAK.min * 0.9 * ACCENT_CELL.fringe]]), 0, 0)).toBe(false);
    expect(accentPeak(grid([[ACCENT_SOLID]]), 0, 0)).toBe(false);
  });
});

describe("contratroca por figura inteira (COUNTER)", () => {
  it("as voltas terminam no alvo certo e a caixa chega de ponta a ponta na maior figura que vota", () => {
    // número par: a última volta escreve em `fig`, que é o que o voto lê
    expect(COUNTER.passes % 2).toBe(0);
    expect(COUNTER.passes).toBeGreaterThanOrEqual(4);
    // metade das voltas anda na linha: `reach` células por volta têm de cobrir a caixa mais larga que vota
    expect(COUNTER.reach * (COUNTER.passes / 2)).toBeGreaterThanOrEqual(COUNTER.maxW);
    expect(COUNTER.reach * (COUNTER.passes / 2)).toBeGreaterThanOrEqual(COUNTER.maxH);
    // a caixa mora num alvo de 8 bits (coluna e linha até 255) e não é a tela inteira (194 × 65 células)
    expect(COUNTER.maxW).toBeLessThan(194 / 2);
    expect(COUNTER.maxH).toBeLessThan(65);
  });
  it("quem trocou segue trocado com menos escuro (não pisca na divisa), e o chão sob os pés pesa menos que o fundo", () => {
    expect(COUNTER.keep).toBeLessThan(COUNTER.dark - 0.1);
    expect(COUNTER.keep).toBeGreaterThan(0.3);
    expect(COUNTER.dark).toBeGreaterThan(0.5); // maioria, não empate
    expect(COUNTER.feet).toBeGreaterThan(0);
    expect(COUNTER.feet).toBeLessThan(1);
    // lobo de 5 × 2 células na orla: chão claro embaixo (7 células do anel), mata em volta (11): tem de trocar
    const dark = 11 * 2;
    const seen = dark + 7 * 2 * COUNTER.feet;
    expect(dark / seen).toBeGreaterThanOrEqual(COUNTER.dark);
    // o mesmo lobo no campo, com a mata só por cima do dorso (7 células escuras, 4 de lado e 7 de chão claras): não
    // troca (0,48); fica entre os dois limiares, então quem já vinha trocado da orla só destroca ao sair de vez
    const top = 7 * 2;
    const open = top / (top + 4 * 2 + 7 * 2 * COUNTER.feet);
    expect(open).toBeLessThan(COUNTER.dark);
    expect(open).toBeGreaterThan(COUNTER.keep);
    // em campo aberto de verdade (um terço do anel escuro, o chão claro) destroca
    expect((6 * 2) / (6 * 2 + 5 * 2 + 7 * 2 * COUNTER.feet)).toBeLessThan(COUNTER.keep);
    expect(COUNTER.min).toBeGreaterThanOrEqual(3);
  });
  it("só vale pra silhueta ao longe: bem depois de a figura virar teatro de sombras", () => {
    expect(COUNTER.from).toBeGreaterThanOrEqual(4 * PUPPET.far);
  });
});

describe("estrada no filtro (ROAD_BAND)", () => {
  it("as beiras vão inteiras até 60 m ou mais e rareiam aos poucos; a trilha pisada acaba bem antes", () => {
    expect(ROAD_BAND.far).toBeGreaterThanOrEqual(60);
    expect(ROAD_BAND.end).toBeGreaterThanOrEqual(ROAD_BAND.far + 20);
    expect(ROAD_BAND.far).toBeGreaterThan(TRAIL_BAND.end);
  });
  it("aceita estrada oblíqua à vista (passo do campo maior que o da trilha), até a estrada caber numa amostra", () => {
    expect(ROAD_BAND.step).toBeGreaterThan(TRAIL_BAND.half * 0.75);
    expect(ROAD_BAND.step).toBeLessThanOrEqual(ROAD_HALF);
    expect(ROAD_BAND.step).toBeLessThan(TRAIL_FIELD.reach);
  });
});

describe("ar ao longe (FAR_AIR)", () => {
  it("o passo das curvas é do mundo e dá de 2 a 16 curvas numa serra de 60 m de desnível vista do outro lado do vale", () => {
    for (const d of [150, 250, 400]) {
      const h = 2 ** Math.floor(Math.log2(d * FAR_AIR.step));
      expect(60 / h, `a ${d} m`).toBeGreaterThanOrEqual(2);
      expect(60 / h, `a ${d} m`).toBeLessThanOrEqual(16);
    }
  });
  it("a crista entre duas massas pede menos que a linha do céu e mais que o ruído de uma encosta lisa", () => {
    expect(FAR_AIR.crest).toBeLessThan(1.1);
    expect(FAR_AIR.crest).toBeGreaterThan(0.25);
  });
});

describe("grão do fim de tarde (DUSK_GRAIN)", () => {
  it("às 15 h não há; quando o relógio diz fim de tarde (16h30) já se vê; às 17h30 está cheio", () => {
    expect(duskGrainAt(sunDir(12).y)).toBe(0);
    expect(duskGrainAt(sunDir(15).y)).toBe(0);
    expect(duskGrainAt(sunDir(16.5).y)).toBeGreaterThanOrEqual(0.1);
    expect(duskGrainAt(sunDir(17.5).y)).toBeGreaterThanOrEqual(DUSK_GRAIN.max * 0.95);
    expect(duskGrainAt(sunDir(7.5).y)).toBeCloseTo(duskGrainAt(sunDir(16.5).y), 6);
    // nunca passa de um terço das casas: é grão, não meio-tom
    expect(DUSK_GRAIN.max).toBeLessThanOrEqual(0.34);
  });
});

describe("o que se vê de cima e a face clara (FAR_AIR.down, PAPER_SNAP)", () => {
  it("do cume (80 m acima, a 600 m) a encosta não leva curva; de lado ou de baixo leva inteira", () => {
    const keep = (eyeAbove: number, dist: number): number => {
      const x = Math.min(1, Math.max(0, (eyeAbove / dist - FAR_AIR.down[0]) / (FAR_AIR.down[1] - FAR_AIR.down[0])));
      return 1 - x * x * (3 - 2 * x);
    };
    expect(keep(80, 600)).toBe(0); // o vale visto do Pico da Cinza (print 15: pauta de ponta a ponta)
    expect(keep(80, 300)).toBe(0);
    expect(keep(20, 600)).toBe(0); // o outro lado do vale, 20 m abaixo do olho: ainda é régua
    expect(keep(0, 300)).toBe(1); // a serra na altura do olho
    expect(keep(-60, 250)).toBe(1); // a encosta vista de baixo (print 31)
    expect(FAR_AIR.down[0]).toBeGreaterThanOrEqual(0); // nunca apaga o que está acima do olho
    expect(FAR_AIR.down[1]).toBeLessThanOrEqual(0.05);
  });
  it("o corte da face clara fica acima do meio da escala e abaixo do papel: tira a marca mais leve, não o meio-tom", () => {
    expect(PAPER_SNAP).toBeGreaterThanOrEqual(0.12); // o tom medido no tronco do print 84 era 0,93 ± o xadrez
    expect(PAPER_SNAP).toBeLessThanOrEqual(0.25);
    expect(1 - PAPER_SNAP).toBeGreaterThan(0.5 + 0.2);
  });
});

describe("crepúsculo e noite ao ar livre (TWILIGHT, NIGHT_POOL)", () => {
  it("o desenho de linha do dia vale enquanto há luz no céu: inteiro às 18h15, pela metade perto das 18h50, zero às 19h30", () => {
    expect(twilightAt(sunDir(18.25).y)).toBe(1);
    expect(twilightAt(sunDir(18.85).y)).toBeGreaterThan(0.2);
    expect(twilightAt(sunDir(18.85).y)).toBeLessThan(0.8);
    expect(twilightAt(sunDir(19.5).y)).toBe(0);
    expect(twilightAt(sunDir(23).y)).toBe(0);
    // a manhã é o espelho
    expect(twilightAt(sunDir(5.75).y)).toBeCloseTo(twilightAt(sunDir(18.25).y), 6);
    expect(TWILIGHT.to).toBeLessThan(TWILIGHT.from);
    expect(TWILIGHT.from).toBeLessThan(0); // só conta com o sol abaixo do horizonte: antes disso é dia
  });
  it("de noite o corte do chão desce (a poça da lanterna), mas não a ponto de o luar virar papel", () => {
    expect(NIGHT_POOL).toBeLessThan(0.5);
    expect(NIGHT_POOL).toBeGreaterThanOrEqual(0.2);
  });
});

describe("acento por célula (ACCENT_OUT, o que o FINAL lê)", () => {
  it("nada, marca e bloco ficam a mais de 60 degraus de 8 bits um do outro e dos cortes do FINAL", () => {
    const tintCut = ACCENT_OUT.tint / 2;
    const blockCut = (ACCENT_OUT.tint + ACCENT_OUT.block) / 2;
    for (const [v, lo, hi] of [[0, -1, tintCut], [ACCENT_OUT.tint, tintCut, blockCut], [ACCENT_OUT.block, blockCut, 2]] as const) {
      const stored = Math.round(v * 255) / 255;
      expect(stored - lo).toBeGreaterThan(60 / 255);
      expect(hi - stored).toBeGreaterThan(60 / 255);
    }
  });
});
