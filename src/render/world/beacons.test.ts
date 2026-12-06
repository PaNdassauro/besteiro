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

  // Rodada 16: o totem deixou de ser um T com chifres e crânios (as personas leram "uma cruz alta", que se confunde com o cruzeiro) e virou três
  // andares de braços caídos em dois planos cruzados, mais curtos a cada andar, com um aro duplo no topo.
  it("totem (rodada 16): três andares de braços caídos, cada um mais curto que o de baixo, em dois planos, e um aro vazado no topo (não é cruz)", () => {
    expect(TOTEM.tiers).toHaveLength(3);
    for (let k = 1; k < TOTEM.tiers.length; k++) {
      expect(TOTEM.tiers[k].half, `andar ${k}: mais curto`).toBeLessThan(TOTEM.tiers[k - 1].half);
      expect(TOTEM.tiers[k].y, `andar ${k}: mais alto`).toBeGreaterThan(TOTEM.tiers[k - 1].y);
    }
    for (const t of TOTEM.tiers) expect(t.drop, "o braço cai").toBeGreaterThan(0.5);
    expect(TOTEM.tiers[0].y, "o primeiro andar já passa da copa").toBeGreaterThanOrEqual(CANOPY_TOP);
    expect(TOTEM.ring.y + TOTEM.ring.r).toBeCloseTo(TOTEM.top, 5);
    expect(TOTEM.top).toBe(BEACON.totem.top);
    expect(BEACON_BODY.totem).toBeCloseTo(TOTEM.barLen, 5);
    expect(TOTEM.barLen).toBeCloseTo(2 * TOTEM.tiers[0].half, 5);
    for (const m of marks.filter((q) => q.beacon === "totem")) {
      const g = groundAt(m.x, m.z);
      const v = near(m.x, m.z);
      const at = `totem ${m.x},${m.z}`;
      const { ux, uz } = totemAxis(m.x, m.z);
      expect(Math.max(...v.map((p) => p.y)) - g, at).toBeGreaterThanOrEqual(TOTEM.top - 0.05);
      // cada andar: a largura de ponta a ponta no nível dele (de frente pro plano) bate com o vão declarado, e a ponta é mais baixa que a raiz
      TOTEM.tiers.forEach((t, k) => {
        const lvl = v.filter((p) => p.y > g + t.y - t.drop - 0.3 && p.y < g + t.y + 0.3);
        const along = lvl.map((p) => p.x * ux + p.z * uz);
        expect(Math.max(...along) - Math.min(...along), `${at}: andar ${k}`).toBeGreaterThanOrEqual(2 * t.half - 0.5);
        const tipY = Math.min(...v.filter((p) => Math.abs(p.x * ux + p.z * uz) > t.half - 0.3 && p.y > g + t.y - t.drop - 0.5 && p.y < g + t.y + 0.3).map((p) => p.y)) - g;
        expect(tipY, `${at}: a ponta do andar ${k} cai`).toBeLessThan(t.y - t.drop * 0.6);
      });
      // os dois planos: ao longo do eixo e do cruzado o vão é o mesmo
      const alongW = v.filter((p) => p.y > g + TOTEM.tiers[0].y - TOTEM.tiers[0].drop - 0.3 && p.y < g + TOTEM.tiers[0].y + 0.3).map((p) => p.x * -uz + p.z * ux);
      expect(Math.max(...alongW) - Math.min(...alongW), `${at}: segundo plano`).toBeGreaterThanOrEqual(TOTEM.barLen - 0.5);
      // de qualquer rumo (a cada 45°) a silhueta dos andares tem ≥ 3 m de largura
      for (const deg of [0, 45, 90, 135]) {
        const a = Math.atan2(uz, ux) + (deg * Math.PI) / 180;
        const t = v.filter((p) => p.y > g + TOTEM.tiers[0].y - TOTEM.tiers[0].drop - 0.3 && p.y < g + TOTEM.tiers[0].y + 0.3).map((p) => p.x * -Math.sin(a) + p.z * Math.cos(a));
        expect(Math.max(...t) - Math.min(...t), `${at}: largura vista a ${deg}°`).toBeGreaterThanOrEqual(3);
      }
      // o aro: vazado (nenhum vértice no miolo) e de 2,6 m de diâmetro, visto de frente pra um dos planos
      const ring = v.filter((p) => p.y > g + TOTEM.ring.y - TOTEM.ring.r - 0.05);
      const rAlong = ring.map((p) => p.x * ux + p.z * uz);
      expect(Math.max(...rAlong) - Math.min(...rAlong), `${at}: aro`).toBeGreaterThanOrEqual(2 * TOTEM.ring.r - 0.1);
      const inner = TOTEM.ring.r - TOTEM.ring.thick - 0.1;
      const core = ring.filter((p) => Math.hypot(p.x * ux + p.z * uz, p.y - g - TOTEM.ring.y) < inner && Math.abs(p.x * -uz + p.z * ux) < 0.6 && Math.hypot(p.x - m.x, p.z - m.z) > TOTEM.pole + 0.1);
      expect(core.length, `${at}: o aro é vazado`).toBe(0);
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
