import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { createGame, step } from "../lib/game";
import { NO_INPUT } from "../lib/player";
import { DuelLayer } from "./duelLayer";

const DT = 1 / 120;

// o ambiente é node: o DragonModel pinta texturas num canvas, então basta um contexto 2d de mentira
beforeAll(() => {
  const noop = (): void => {};
  const ctx = new Proxy({}, { get: (_t, k) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: noop }) : noop), set: () => true });
  const doc = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  (globalThis as unknown as { document: unknown }).document = doc;
});

describe("DuelLayer", () => {
  it("desenha 3 s de duelo sem NaN e o clear esconde os efeitos", () => {
    const layer = new DuelLayer();
    const s = createGame(1);
    let clock = 0;
    for (let i = 0; i < 360; i++) {
      step(s, NO_INPUT, DT);
      clock += DT;
      layer.update(s, s.events, DT, clock);
    }
    expect(layer.group.children.length).toBeGreaterThan(0);
    layer.group.updateMatrixWorld(true);
    let bad = 0;
    layer.group.traverse((o) => {
      if (o.matrixWorld.elements.some((v) => Number.isNaN(v))) bad++;
      if (o instanceof THREE.InstancedMesh) {
        for (let k = 0; k < o.count; k++) {
          const m = new THREE.Matrix4();
          o.getMatrixAt(k, m);
          if (m.elements.some((v) => Number.isNaN(v))) bad++;
        }
      }
    });
    expect(bad).toBe(0);
    expect(Number.isFinite(layer.shake)).toBe(true);

    layer.clear();
    const inst: THREE.InstancedMesh[] = [];
    layer.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) inst.push(o);
    });
    expect(inst.length).toBeGreaterThan(0);
    expect(inst.every((m) => m.count === 0 || !m.visible)).toBe(true);
  });
});
