import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { createDragon, radiusAt, spineAt, SPINE_N } from "../lib/dragon";
import { accentRadius, bodyRadius, DragonModel, spineInto, wingPose, wingPoseInto } from "./dragonModel";
import { FIGURE_GEO_MATERIAL, HOSTILE_GEO_MATERIAL } from "./obra";

// o ambiente é node: o DragonModel pinta texturas num canvas, então basta um contexto 2d de mentira
beforeAll(() => {
  const noop = (): void => {};
  const ctx = new Proxy({}, { get: (_t, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: noop }) : noop), set: () => true });
  (globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

describe("perfil do corpo", () => {
  it("pescoço fino, tronco cheio, cauda que afina até uma ponta", () => {
    const neck = bodyRadius(2);
    const trunk = Math.max(...Array.from({ length: 40 }, (_, i) => bodyRadius(4 + i * 0.15)));
    expect(trunk).toBeGreaterThan(neck * 2.5);
    // depois do tronco o raio só diminui, até quase nada na ponta
    let last = Infinity;
    for (let t = 7.5; t <= SPINE_N - 1; t += 0.25) {
      const r = bodyRadius(t);
      expect(r).toBeLessThanOrEqual(last + 1e-9);
      last = r;
    }
    expect(bodyRadius(SPINE_N - 1)).toBeLessThan(0.15);
    expect(bodyRadius(-3)).toBe(bodyRadius(0));
    expect(bodyRadius(99)).toBe(bodyRadius(SPINE_N - 1));
  });

  it("o desenho não passa muito do raio de colisão da simulação no tronco e na anca", () => {
    for (let t = 4; t <= 12; t += 0.5) expect(bodyRadius(t)).toBeLessThanOrEqual(radiusAt(t) * 1.4);
  });
});

describe("acento", () => {
  it("accentRadius cresce com a distância entre o piso e o teto", () => {
    expect(accentRadius(1, 0.3, 0.02, 0.8)).toBe(0.3);
    expect(accentRadius(30, 0.3, 0.02, 0.8)).toBeCloseTo(0.6);
    expect(accentRadius(500, 0.3, 0.02, 0.8)).toBe(0.8);
  });
});

describe("sem alocação por quadro", () => {
  it("spineInto dá o mesmo ponto que spineAt", () => {
    const d = createDragon(1);
    d.spine.forEach((v, i) => {
      v.x += Math.sin(i) * 2;
      v.y += i * 0.3;
    });
    const out = new THREE.Vector3();
    for (let t = -1; t <= SPINE_N + 1; t += 0.37) {
      const ref = spineAt(d.spine, t);
      spineInto(out, d.spine, t);
      expect(out.distanceTo(new THREE.Vector3(ref.x, ref.y, ref.z))).toBeLessThan(1e-9);
    }
  });

  it("wingPoseInto reaproveita a pose e dá o mesmo que wingPose", () => {
    const into = wingPose(0, 0);
    const tips = into.tips;
    for (const [flap, fold] of [[0.6, 0.1], [-0.25, 0.9], [0, 1]] as const) {
      const ref = wingPose(flap, fold);
      wingPoseInto(into, flap, fold);
      expect(into.tips).toBe(tips);
      expect(into.wrist.distanceTo(ref.wrist)).toBeLessThan(1e-12);
      tips.forEach((t, i) => expect(t.distanceTo(ref.tips[i])).toBeLessThan(1e-12));
    }
  });

  it("update escreve na mesma geometria da membrana, sem NaN, em todos os modos", () => {
    const model = new DragonModel();
    const d = createDragon(1);
    for (const mode of ["circle", "breath", "swoop", "slamLanded", "dead"] as const) {
      d.mode = mode;
      d.mouth = mode === "breath" ? 1 : 0;
      model.update(d, 1.3, 1 / 60);
    }
    model.group.updateMatrixWorld(true);
    model.group.traverse((o) => {
      expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true);
      if (o instanceof THREE.InstancedMesh) expect(Array.from(o.instanceMatrix.array).every(Number.isFinite)).toBe(true);
      const g = (o as THREE.Mesh).geometry;
      if (g) expect(Array.from(g.getAttribute("position").array).every(Number.isFinite)).toBe(true);
    });
  });
});

describe("aro do dragão", () => {
  it("é de papel enquanto ele voa e vira acento só com o golpe armado (aviso ou golpe); volta quando o golpe passa", () => {
    const d = createDragon(1);
    const model = new DragonModel();
    const marked: THREE.Mesh[] = [];
    model.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.geoMaterial) marked.push(m);
    });
    expect(marked.length).toBeGreaterThan(0);
    const all = (mat: THREE.Material): boolean => marked.every((m) => m.userData.geoMaterial === mat);
    d.mode = "circle";
    model.update(d, 0, 1 / 60);
    expect(all(FIGURE_GEO_MATERIAL)).toBe(true);
    for (const mode of ["breathTell", "breath", "swoopTell", "swoop", "slamDive"] as const) {
      d.mode = mode;
      model.update(d, 0, 1 / 60);
      expect(all(HOSTILE_GEO_MATERIAL)).toBe(true);
    }
    for (const mode of ["slamLanded", "recover", "circle"] as const) {
      d.mode = mode;
      model.update(d, 0, 1 / 60);
      expect(all(FIGURE_GEO_MATERIAL)).toBe(true);
    }
  });
});
