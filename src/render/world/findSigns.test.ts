import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { finds, type FindKind } from "../../lib/world/finds";
import { allSites } from "../../lib/world/sites";
import { FindSigns, promisesSmoke, SIGN_CALLS, SIGN_MIN_TOP, TRI_BUDGET } from "./findSigns";

const KINDS: FindKind[] = ["cova", "eremita", "carroca", "mirante", "ruina", "bote", "esconderijo", "altar"];
const signs = new FindSigns(finds(), allSites());
const here = { x: 0, y: 2, z: 0 };

describe("sinais dos achados", () => {
  it("todo achado tem um sinal construído", () => {
    expect(signs.info.map((i) => i.id)).toEqual(finds().map((f) => f.id));
    for (const i of signs.info) expect(i.tris, `achado ${i.id}`).toBeGreaterThan(0);
  });

  it("todo tipo de achado tem construtor e altura mínima definida, e os achados usam todos os tipos", () => {
    for (const k of KINDS) {
      expect(SIGN_MIN_TOP[k], k).toBeGreaterThan(0);
      expect(signs.info.some((i) => i.kind === k), k).toBe(true);
    }
    expect(Object.keys(SIGN_MIN_TOP).sort()).toEqual([...KINDS].sort());
  });

  it("cada sinal alcança o topo definido pro seu tipo", () => {
    for (const i of signs.info) expect(i.top, `${i.kind} #${i.id}`).toBeGreaterThanOrEqual(SIGN_MIN_TOP[i.kind]);
  });

  it("os tipos que chamam o olhar passam de 6 m, acima do pinheiro baixo na clareira e de uma casa", () => {
    for (const i of signs.info.filter((s) => SIGN_CALLS.includes(s.kind))) expect(i.top, `${i.kind} #${i.id}`).toBeGreaterThanOrEqual(6);
  });

  it("o orçamento é de no máximo 300 triângulos por sinal", () => {
    for (const i of signs.info) expect(i.tris, `${i.kind} #${i.id}`).toBeLessThanOrEqual(TRI_BUDGET);
  });

  it("a fumaça sai só de cabana cuja pista promete fumaça, e passa da copa (16 m)", () => {
    for (const f of finds()) {
      const info = signs.info.find((i) => i.id === f.id);
      expect(info?.smoke, f.name).toBe(promisesSmoke(f));
    }
    const lit = signs.info.filter((i) => i.smoke);
    expect(lit.length).toBeGreaterThanOrEqual(2);
    for (const i of lit) expect(i.top).toBeGreaterThanOrEqual(16);
  });

  it("nada que se mexe projeta sombra (o mapa de sombra só se refaz quando algo muda)", () => {
    expect(signs.animated.length).toBeGreaterThanOrEqual(3);
    for (const m of signs.animated) expect(m.castShadow, m.name).toBe(false);
  });

  it("o update por quadro não cria nem troca buffers: bandeiras mexem no lugar e a fumaça tem tamanho fixo", () => {
    const flags = signs.group.getObjectByName("signs:flags") as THREE.Mesh;
    const pos = flags.geometry.getAttribute("position");
    const arr = pos.array;
    const before = Array.from(arr.slice(0, 60));
    signs.update(1.3, { x: 0, y: 2, z: 0 }, 1, []);
    signs.update(2.9, { x: 0, y: 2, z: 0 }, 1, []);
    expect(flags.geometry.getAttribute("position").array).toBe(arr);
    expect(Array.from(arr.slice(0, 60))).not.toEqual(before);
    for (const v of arr) expect(Number.isFinite(v)).toBe(true);
    const smoke = signs.group.getObjectByName("signs:smoke") as THREE.InstancedMesh;
    expect(smoke.count).toBe(signs.info.filter((i) => i.smoke).length * 7);
  });

  it("o brilho do baú só acende a menos de 15 m e some quando o achado já foi aberto; a lanterna só cresce de noite", () => {
    const beads = signs.group.getObjectByName("signs:beads") as THREE.InstancedMesh;
    const lanterns = signs.info.filter((i) => i.kind === "mirante").length;
    const f = finds().find((x) => x.kind === "carroca");
    if (!f) throw new Error("sem carroça");
    const near = { x: f.loot.x + 6, y: 2, z: f.loot.z };
    signs.update(0, near, 1, []);
    expect(beads.count).toBe(lanterns + 1);
    signs.update(0, near, 1, [f.id]);
    expect(beads.count).toBe(lanterns);
    signs.update(0, { x: f.loot.x + 40, y: 2, z: f.loot.z }, 1, []);
    expect(beads.count).toBe(lanterns);
    // de dia a lanterna do mirante mais longe tem o mesmo tamanho a 30 m e a 200 m; de noite cresce até ×3
    const m = new THREE.Matrix4();
    const first = finds().find((x) => x.kind === "mirante");
    if (!first) throw new Error("sem mirante");
    const sizeAt = (d: number, day: number): number => {
      signs.update(0, { x: first.x + d, y: 20, z: first.z }, day, []);
      beads.getMatrixAt(0, m);
      return new THREE.Vector3().setFromMatrixScale(m).x;
    };
    expect(sizeAt(200, 1)).toBeCloseTo(sizeAt(30, 1), 1);
    expect(sizeAt(200, 0) / sizeAt(200, 1)).toBeLessThanOrEqual(3.01);
    expect(sizeAt(200, 0)).toBeGreaterThan(sizeAt(200, 1) * 1.5);
    signs.update(0, here, 1, []);
  });
});
