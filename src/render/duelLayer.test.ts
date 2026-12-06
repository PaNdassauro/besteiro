import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { createGame, step } from "../lib/game";
import { NO_INPUT } from "../lib/player";
import { DuelLayer } from "./duelLayer";
import { HOSTILE_GEO_MATERIAL, NO_OUTLINE_LAYER } from "./obra";
import { GLOW_COLOR } from "./world/siteMeshes";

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
    // "mostrado" = ele e todos os ancestrais visíveis (o dragão inteiro some junto com o grupo dele)
    const shown = (o: THREE.Object3D): boolean => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
      return true;
    };
    expect(inst.every((m) => m.count === 0 || !shown(m))).toBe(true);
  });

  it("malha instanciada sem instância viva fica escondida (nada de desenho com count = 0)", () => {
    const layer = new DuelLayer();
    const s = createGame(1);
    s.bolts.length = 0;
    s.burns.length = 0;
    s.fireballs.length = 0;
    s.waves.length = 0;
    layer.update(s, [], DT, 0.1);
    const all: THREE.InstancedMesh[] = [];
    layer.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) all.push(o);
    });
    const empties = all.filter((m) => m.count === 0);
    expect(empties.length).toBeGreaterThanOrEqual(3); // virotes, fogo, chão em chamas (faíscas só com impacto)
    expect(empties.every((m) => !m.visible)).toBe(true);
  });

  describe("dragão", () => {
    const meshesOf = (layer: DuelLayer): THREE.Mesh[] => {
      const list: THREE.Mesh[] = [];
      layer.group.children[0].traverse((o) => {
        if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
      });
      return list;
    };

    it("tem poucas malhas (corpo instanciado) e toda malha da camada 0 tem geoMaterial de figura hostil (o dragão é inimigo em todos os modos)", () => {
      const layer = new DuelLayer();
      const meshes = meshesOf(layer);
      expect(meshes.length).toBeLessThanOrEqual(50); // eram ~280 chamadas de desenho
      const inst = meshes.filter((m) => m instanceof THREE.InstancedMesh);
      expect(inst.length).toBeGreaterThanOrEqual(3); // tronco, placas e espinhos
      for (const m of meshes) {
        if (m.layers.mask === 1) expect(m.userData.geoMaterial).toBe(HOSTILE_GEO_MATERIAL);
        else expect(m.userData.geoMaterial).toBeUndefined();
      }
    });

    it("update não muda o número de filhos nem de malhas", () => {
      const layer = new DuelLayer();
      const s = createGame(1);
      const count = (): number => {
        let n = 0;
        layer.group.children[0].traverse(() => n++);
        return n;
      };
      const before = count();
      let clock = 0;
      for (let i = 0; i < 240; i++) {
        step(s, NO_INPUT, DT);
        clock += DT;
        layer.update(s, s.events, DT, clock);
      }
      expect(count()).toBe(before);
    });

    it("olhos e garganta em brasa no acento: fora do contorno, sem névoa, e crescem com a distância", () => {
      const layer = new DuelLayer();
      const s = createGame(1);
      const glows = meshesOf(layer).filter((m) => {
        const mat = m.material as THREE.MeshBasicMaterial;
        return m.layers.isEnabled(NO_OUTLINE_LAYER) && mat.color?.getHex() === GLOW_COLOR;
      });
      expect(glows.length).toBeGreaterThanOrEqual(3); // dois olhos, a garganta e (invisível fora do sopro) a boca
      for (const m of glows) expect((m.material as THREE.MeshBasicMaterial).fog).toBe(false);
      const eye = glows.find((m) => m.visible && m.scale.x > 0) as THREE.Mesh;
      const size = (cam: THREE.Vector3): number => {
        layer.update(s, [], DT, 0.1, cam);
        return eye.scale.x;
      };
      layer.group.updateMatrixWorld(true);
      const head = s.dragon.spine[0];
      const near = size(new THREE.Vector3(head.x + 5, head.y, head.z));
      const far = size(new THREE.Vector3(head.x + 50, head.y, head.z));
      expect(far).toBeGreaterThan(near);
      expect(Number.isFinite(far)).toBe(true);
    });
  });
});
