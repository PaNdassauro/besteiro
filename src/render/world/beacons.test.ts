import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BEACON, BEACON_BODY, CANOPY_TOP } from "../../lib/world/beacons";
import { groundAt } from "../../lib/world/field";
import { WAYMARKS } from "../../lib/world/sites";
import { BEACON_MESH_MIN, Beacons, columnRadius, TOTEM, totemAxis } from "./beacons";

describe("faróis de mata", () => {
  const marks = WAYMARKS.filter((m) => m.beacon);
  const b = new Beacons(WAYMARKS);

  it("são 5 ou 6, no máximo dois de cada tipo, e cada um no pé de um marco", () => {
    expect(marks.length).toBeGreaterThanOrEqual(5);
    expect(marks.length).toBeLessThanOrEqual(6);
    for (const k of ["arvore", "totem", "fogo"] as const) expect(marks.filter((m) => m.beacon === k).length, k).toBeLessThanOrEqual(2);
    expect(new Set(marks.map((m) => m.beacon)).size).toBe(3);
    expect(b.info).toHaveLength(marks.length);
  });

  it("a malha fixa de cada um passa da copa mais alta (17,5 m) e dos 14 m pedidos", () => {
    for (const i of b.info) {
      expect(i.top, `${i.kind} ${i.x},${i.z}`).toBeGreaterThanOrEqual(BEACON_MESH_MIN[i.kind]);
      expect(i.top).toBeGreaterThanOrEqual(14);
    }
    for (const k of ["arvore", "totem"] as const) expect(BEACON[k].top).toBeGreaterThan(CANOPY_TOP);
    expect(BEACON.fogo.top).toBeGreaterThan(CANOPY_TOP);
  });

  it("a geometria sai do chão e fica de pé: o ponto mais alto bate com o topo declarado", () => {
    const solid = b.group.getObjectByName("beacons:solid") as THREE.Mesh;
    const pos = solid.geometry.getAttribute("position");
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
    const tallest = Math.max(...b.info.map((i) => groundAt(i.x, i.z) + i.top));
    expect(maxY).toBeCloseTo(tallest, 0);
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
  });

  it("o fogo tem fumaça que passa dos 30 m; os seis têm brasa em acento no alto (duas pedras cada)", () => {
    expect(marks).toHaveLength(6);
    const smoke = b.group.getObjectByName("beacons:smoke") as THREE.InstancedMesh;
    const embers = b.group.getObjectByName("beacons:embers") as THREE.InstancedMesh;
    expect(smoke.count).toBeGreaterThan(0);
    expect(embers.count).toBe(marks.length * 2);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let top = -Infinity;
    for (let i = 0; i < smoke.count; i++) {
      smoke.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      top = Math.max(top, p.y);
    }
    const base = Math.min(...marks.filter((q) => q.beacon === "fogo").map((q) => groundAt(q.x, q.z)));
    expect(top).toBeGreaterThan(base + 30);
  });

  /** Vértices da malha fixa a até 7 m (em planta) do farol: os faróis ficam a centenas de metros uns dos outros. */
  const near = (x: number, z: number): { x: number; y: number; z: number }[] => {
    const pos = (b.group.getObjectByName("beacons:solid") as THREE.Mesh).geometry.getAttribute("position");
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) <= 7) out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    return out;
  };
  const widest = (v: { x: number; z: number }[]): number => {
    let w = 0;
    for (let a = 0; a < Math.PI; a += Math.PI / 36) {
      const t = v.map((p) => p.x * Math.cos(a) + p.z * Math.sin(a));
      w = Math.max(w, Math.max(...t) - Math.min(...t));
    }
    return w;
  };

  it("árvore morta: massa larga acima da copa (leque de 8 m ou mais) e um tronco de 1 m", () => {
    for (const m of marks.filter((q) => q.beacon === "arvore")) {
      const g = groundAt(m.x, m.z);
      const v = near(m.x, m.z);
      expect(widest(v.filter((p) => p.y > g + CANOPY_TOP - 0.5)), `leque ${m.x},${m.z}`).toBeGreaterThanOrEqual(BEACON_BODY.arvore - 0.05);
      expect(widest(v.filter((p) => p.y < g - 0.2)), "tronco: o anel da base").toBeGreaterThanOrEqual(1);
    }
  });

  it("acima da copa a malha fixa é toda tinta: ali o fundo é o céu, papel de dia (peça clara sumia em print)", () => {
    const geo = (b.group.getObjectByName("beacons:solid") as THREE.Mesh).geometry;
    const pos = geo.getAttribute("position");
    const col = geo.getAttribute("color");
    let above = 0;
    for (const m of marks) {
      const g = groundAt(m.x, m.z);
      for (let i = 0; i < pos.count; i++) {
        if (Math.hypot(pos.getX(i) - m.x, pos.getZ(i) - m.z) > 7 || pos.getY(i) < g + CANOPY_TOP) continue;
        above++;
        expect(Math.max(col.getX(i), col.getY(i), col.getZ(i)), `${m.beacon} ${m.x},${m.z}`).toBeLessThan(0.35);
      }
    }
    expect(above).toBeGreaterThan(50);
  });

  it("totem: acima da copa é um T com chifres (trave de 4 m ou mais por 0,6 m ou mais, chifres nas pontas, crânios de 0,9 m ou mais em bloco), a brasa no centro", () => {
    expect(TOTEM.barLen).toBeGreaterThanOrEqual(4);
    expect(TOTEM.barThick).toBeGreaterThanOrEqual(0.6);
    for (const s of TOTEM.skull) expect(s).toBeGreaterThanOrEqual(0.9);
    expect(TOTEM.top).toBe(BEACON.totem.top);
    expect(BEACON_BODY.totem).toBeCloseTo(TOTEM.barLen, 5);
    for (const m of marks.filter((q) => q.beacon === "totem")) {
      const g = groundAt(m.x, m.z);
      const v = near(m.x, m.z);
      const at = `totem ${m.x},${m.z}`;
      // a trave: largura de ponta a ponta e espessura, no nível dela
      const bar = v.filter((p) => p.y > g + TOTEM.barY - TOTEM.barThick / 2 - 0.01 && p.y < g + TOTEM.barY + TOTEM.barThick / 2 + 0.01);
      expect(widest(bar), `${at}: trave`).toBeGreaterThanOrEqual(TOTEM.barLen - 0.05);
      const ys = bar.map((p) => p.y);
      expect(Math.max(...ys) - Math.min(...ys), `${at}: espessura`).toBeGreaterThanOrEqual(0.6);
      // os chifres sobem acima da trave, das duas pontas, e a forma toda passa da copa
      const horns = v.filter((p) => p.y > g + TOTEM.barY + 1.6);
      expect(horns.length, `${at}: chifres`).toBeGreaterThan(0);
      expect(widest(horns), `${at}: os chifres abrem de uma ponta a outra`).toBeGreaterThanOrEqual(3);
      expect(Math.max(...v.map((p) => p.y)) - g, at).toBeGreaterThanOrEqual(TOTEM.top - 0.05);
      // crânios: blocos cheios pendurados sob a trave, juntos mais largos que 3 m
      const skulls = v.filter((p) => p.y > g + TOTEM.barY - 2.6 && p.y < g + TOTEM.barY - TOTEM.barThick / 2 - 0.4);
      expect(widest(skulls), `${at}: crânios`).toBeGreaterThanOrEqual(3);
      // a trave fica de lado pro centro do vale (de frente pra quem vem): o eixo dela ⟂ ao rumo do centro, a menos de 10°
      const { ux, uz } = totemAxis(m.x, m.z);
      let best = 0;
      let bestW = 0;
      for (let a = 0; a < Math.PI; a += Math.PI / 90) {
        const t = bar.map((p) => p.x * Math.cos(a) + p.z * Math.sin(a));
        const w = Math.max(...t) - Math.min(...t);
        if (w > bestW) [best, bestW] = [a, w];
      }
      // a segunda trave, cruzada com a primeira: vista de ponta pra primeira (o print do oeste, 91) a largura que sobra é a dela
      expect(TOTEM.crossLen).toBeGreaterThanOrEqual(3.5);
      const tAlong = bar.map((p) => p.x * -uz + p.z * ux); // ao longo da trave cruzada
      expect(Math.max(...tAlong) - Math.min(...tAlong), `${at}: trave cruzada`).toBeGreaterThanOrEqual(TOTEM.crossLen - 0.05);
      for (const deg of [0, 45, 90, 135]) {
        const a = Math.atan2(uz, ux) + (deg * Math.PI) / 180; // rumo de quem olha: de qualquer um, a silhueta tem ≥ 3 m
        const t = bar.map((p) => p.x * -Math.sin(a) + p.z * Math.cos(a));
        expect(Math.max(...t) - Math.min(...t), `${at}: largura vista a ${deg}°`).toBeGreaterThanOrEqual(3);
      }
      const want = Math.atan2(uz, ux);
      const diff = Math.abs(((((best - want) * 180) / Math.PI) % 180 + 270) % 180 - 90);
      expect(diff, `${at}: a trave de frente pro centro`).toBeLessThanOrEqual(10);
    }
  });

  it("a coluna de fumaça afina com a altura: o raio nunca cresce da base pro topo", () => {
    let last = Infinity;
    for (let u = 0; u <= 1; u += 0.05) {
      const r = columnRadius(Math.min(1, u));
      expect(r).toBeLessThanOrEqual(last + 1e-9);
      last = r;
    }
    expect(columnRadius(0) * 2).toBeGreaterThanOrEqual(BEACON_BODY.fogo - 0.05);
    expect(columnRadius(1)).toBeLessThan(columnRadius(0) / 2);
  });

  it("a fumaça é tinta de dia e clareia de noite; update não quebra em nenhum instante", () => {
    const mat = (b.group.getObjectByName("beacons:smoke") as THREE.InstancedMesh).material as THREE.MeshBasicMaterial;
    b.update(3.7, 1);
    const day = mat.color.r;
    b.update(3.7, 0);
    expect(mat.color.r).toBeGreaterThan(day);
    for (const t of [0, 1, 17.5, 1e4]) expect(() => b.update(t, 0.5)).not.toThrow();
  });
});
