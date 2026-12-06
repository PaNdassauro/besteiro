import { describe, expect, it } from "vitest";
import { densityReport, DENSITY_STEP, payoffReport, payoffs, reachFromRoad, things } from "./density";
import { MARCO_NOTES } from "./rpg/lore";
import { minors } from "./world/minor";
import { WAYMARKS } from "./world/sites";
import { waterLevel } from "./world/field";

describe("mapa médio porém ultra denso", () => {
  const r = densityReport();

  it("é médio: uns 30 hectares de chão pisável num vale de 41", () => {
    expect(r.walkableHa).toBeGreaterThan(25);
    expect(r.walkableHa).toBeLessThan(41);
  });

  it("é denso de mato: mais de mil plantas e pedras por hectare", () => {
    expect(r.propsPerHa).toBeGreaterThan(1000);
  });

  it("é denso de coisa: de metade do chão pisável há algo a menos de 30 m, e de nove décimos, a menos de 50 m", () => {
    expect(r.things).toBeGreaterThanOrEqual(350);
    expect(r.median).toBeLessThanOrEqual(30);
    expect(r.p90).toBeLessThanOrEqual(50);
  });

  it("não tem buraco: de nenhum ponto pisável se anda mais de 80 m sem achar nada", () => {
    expect(r.holes).toEqual([]);
    expect(r.max).toBeLessThanOrEqual(80);
  });

  it("os marcos de beira de vale ficam em chão seco e contam como coisa", () => {
    const all = things();
    for (const m of WAYMARKS) {
      expect(waterLevel(m.x, m.z), `${m.kind} ${m.x},${m.z}`).toBeNull();
      expect(all.some((t) => t.type === "obra" && Math.hypot(t.x - m.x, t.z - m.z) < 0.01)).toBe(true);
    }
  });

  it("os marcos têm inscrição: uma nota de lore para cada um", () => {
    expect(MARCO_NOTES).toHaveLength(WAYMARKS.length);
    expect(new Set(MARCO_NOTES.map((n) => n.text)).size).toBe(WAYMARKS.length);
  });
});

describe("mapa denso de conteúdo que paga (e não só de cenário)", () => {
  const p = payoffReport();

  it("conta só o que se interage e rende algo: peça de construção e mato ficam de fora", () => {
    const all = payoffs();
    expect(all.length).toBe(p.count);
    expect(p.count).toBeLessThan(things().length);
    expect(Object.keys(p.byType).sort()).toEqual(["achado", "bicho", "gente", "lugar", "marco", "miudo", "santuario"]);
    expect(p.byType.marco).toBe(WAYMARKS.length);
    expect(p.byType.miudo).toBe(minors().length);
    expect(p.byType.achado).toBe(21);
  });

  // com os miúdos o vale fecha bem melhor que o piso de 30/50/75 m; trava os números de agora com pequena folga
  it("de metade do chão pisável há algo que paga a menos de 23 m, de nove décimos a menos de 33 m, e de qualquer ponto a menos de 47 m", () => {
    expect(p.median).toBeLessThanOrEqual(23);
    expect(p.p90).toBeLessThanOrEqual(33);
    expect(p.max).toBeLessThanOrEqual(47);
    expect(p.holes).toEqual([]);
  });

  it("sem os miúdos o piso antigo não fecha (por isso eles existem): a máxima passa de 75 m", () => {
    const semMiudos = payoffReport(75, payoffs().filter((t) => t.type !== "miudo"));
    expect(semMiudos.max).toBeGreaterThan(75);
  });

  it("cada marco se alcança a pé: há chão alcançável a menos de 3 m dele", () => {
    const reach = reachFromRoad();
    for (const m of WAYMARKS) {
      let ok = false;
      for (let dx = -3; dx <= 3 && !ok; dx += 1) for (let dz = -3; dz <= 3 && !ok; dz += 1) ok = Math.hypot(dx, dz) <= 2.8 && reach(m.x + dx, m.z + dz);
      expect(ok, `${m.kind} ${m.x},${m.z}`).toBe(true);
    }
    expect(DENSITY_STEP).toBe(10);
  });
});
