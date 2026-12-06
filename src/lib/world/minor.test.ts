import { describe, expect, it } from "vitest";
import { reachFromRoad } from "../density";
import { PEDRA_NOTES } from "../rpg/lore";
import { groundAt, waterLevel } from "./field";
import { HALF } from "./layout";
import { JIRAU_NOTES } from "../rpg/minorLore";
import { finds } from "./finds";
import { MINOR_BESIDE_TRAIL, MINOR_BODY, MINOR_CYCLE, MINOR_PERMANENT, MINOR_PIECE, MINOR_REACH, minors, type MinorKind } from "./minor";
import { allSites } from "./sites";
import { world } from "./world";

const list = minors();

describe("minors(): os dados dos miúdos", () => {
  it("são sempre os mesmos, em ordem, com id igual ao índice", () => {
    expect(minors()).toBe(list);
    expect(list.map((m) => m.id)).toEqual(list.map((_, i) => i));
    expect(list.length).toBeGreaterThanOrEqual(60);
  });

  it("os 77 primeiros não mudam (o save antigo guarda `minorsTaken` por id) e os 135 acrescentados não têm aljava (teto de virotes)", () => {
    expect(list).toHaveLength(212); // 162 até a rodada 14; mais 50 na 15 (ids 162 a 211, ver `minor.rodada15.test.ts`)
    expect(list.slice(0, 77).map((m) => m.kind)).toEqual(Array.from({ length: 77 }, (_, i) => MINOR_CYCLE[i % MINOR_CYCLE.length]));
    expect(list[0]).toMatchObject({ kind: "aljava", x: -60.2, z: -9 });
    expect(list[77]).toMatchObject({ kind: "pedra", x: 92, z: 200 });
    expect(list.slice(77).map((m) => m.kind)).not.toContain("aljava");
  });

  it("repartem os cinco tipos, e cada pedra riscada tem o seu texto", () => {
    const by = (k: string): number => list.filter((m) => m.kind === k).length;
    for (const k of new Set(MINOR_CYCLE)) expect(by(k), k).toBeGreaterThan(5);
    expect(by("pedra")).toBeLessThanOrEqual(PEDRA_NOTES.length);
  });

  it("ficam dentro do vale, em chão seco, plano e alcançável a pé", () => {
    const reach = reachFromRoad();
    for (const m of list) {
      const at = `${m.kind}#${m.id} ${m.x},${m.z}`;
      expect(Math.abs(m.x), at).toBeLessThan(HALF);
      expect(Math.abs(m.z), at).toBeLessThan(HALF);
      // a própria peça barra o centro: o que importa é ter chão alcançável ao alcance da tecla de interagir
      let near = false;
      for (let dx = -2; dx <= 2 && !near; dx += 1) for (let dz = -2; dz <= 2 && !near; dz += 1) near = Math.hypot(dx, dz) <= MINOR_REACH - 0.2 && reach(m.x + dx, m.z + dz);
      expect(near, `${at}: alcançável`).toBe(true);
      const g = groundAt(m.x, m.z);
      for (const [dx, dz] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]] as const) {
        expect(waterLevel(m.x + dx, m.z + dz), `${at}: seco`).toBeNull();
        expect(Math.abs(groundAt(m.x + dx, m.z + dz) - g), `${at}: plano`).toBeLessThanOrEqual(1.1);
      }
    }
  });

  it("não nascem dentro de colisor nem de outra peça, nem colados uns nos outros", () => {
    const w = world();
    const mine = new Set(allSites().filter((s) => list.some((m) => m.x === s.x && m.z === s.z)));
    expect(mine.size).toBe(list.length);
    for (const m of list) {
      const at = `${m.kind}#${m.id}`;
      // o colisor da própria peça não conta: o raio de 0,5 m cabe dentro da menor (a ervinha não tem)
      for (const s of w.sites) {
        if (mine.has(s)) continue;
        expect(Math.hypot(s.x - m.x, s.z - m.z), `${at} perto de ${s.kind}`).toBeGreaterThan(Math.hypot(s.w, s.d) / 2 + 1);
      }
      for (const o of list) if (o.id > m.id) expect(Math.hypot(o.x - m.x, o.z - m.z), `${at} e #${o.id}`).toBeGreaterThanOrEqual(8);
    }
  });

  it("cada miúdo vira uma peça no mundo, do tamanho do seu tipo", () => {
    for (const m of list) {
      const { piece, w, d, h } = MINOR_PIECE[m.kind];
      const s = allSites().find((q) => q.x === m.x && q.z === m.z);
      expect(s, `${m.kind}#${m.id}`).toBeDefined();
      expect(s).toMatchObject({ kind: piece, w, d, h, place: null });
    }
  });

  it("os 18 usáveis de mata (ids 144 a 161): seis jiraus, seis árvores ocas e seis ossadas, que são a coisa e por isso ficam e barram", () => {
    const mata = list.slice(144, 162);
    expect(mata).toHaveLength(18);
    for (const k of ["jirau", "colmeia", "ossada"] as MinorKind[]) {
      expect(mata.filter((m) => m.kind === k), k).toHaveLength(6);
      expect(MINOR_PERMANENT.has(k) && MINOR_BESIDE_TRAIL.has(k), k).toBe(true);
    }
    expect(list.slice(0, 144).some((m) => MINOR_PERMANENT.has(m.kind))).toBe(false);
    expect(list.slice(162).filter((m) => MINOR_PERMANENT.has(m.kind))).toHaveLength(34); // os da rodada 15: 17 árvores ocas e 17 ossadas (sem jirau novo: o jirau pede alvo e rumo no texto)
    expect(MINOR_BODY.jirau).toBeGreaterThan(0.5);
    expect(MINOR_BODY.colmeia).toBeGreaterThan(0.5);
  });

  it("o jirau aponta pro lugar do texto: o rumo e a distância batem (70 a 220 m)", () => {
    const jiraus = list.filter((m) => m.kind === "jirau");
    expect(jiraus).toHaveLength(JIRAU_NOTES.length);
    // rumo que o texto de cada jirau cita, na ordem
    const rumo = ["sul", "sul", "nordeste", "nordeste", "norte", "nordeste"];
    jiraus.forEach((m, i) => {
      const t = JIRAU_NOTES[i].target;
      expect(t.type).toBe("achado");
      const f = finds().find((q) => q.id === (t.type === "achado" ? t.id : -1));
      if (!f) throw new Error("achado sumiu");
      const d = Math.hypot(f.x - m.x, f.z - m.z);
      expect(d, `jirau ${i}`).toBeGreaterThan(70);
      expect(d, `jirau ${i}`).toBeLessThan(220);
      // o rumo: norte é -z, leste é +x
      const dx = f.x - m.x;
      const dz = f.z - m.z;
      const norte = dz < -Math.abs(dx) * 0.4;
      const sul = dz > Math.abs(dx) * 0.4;
      const leste = dx > Math.abs(dz) * 0.4;
      const ok = rumo[i] === "sul" ? sul : rumo[i] === "norte" ? norte : norte && leste;
      expect(ok, `jirau ${i} (${rumo[i]})`).toBe(true);
    });
  });
});
