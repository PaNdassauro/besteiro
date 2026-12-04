import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { place } from "../../lib/world/layout";
import { world } from "../../lib/world/world";
import { groupProps, PROP_CHUNK, PropField, PROP_RANGE } from "./propField";

describe("groupProps", () => {
  const w = world();
  const groups = groupProps(w.props);

  it("toda prop do mundo cai em exatamente um grupo, dentro do seu pedaço", () => {
    const seen = new Set();
    let total = 0;
    for (const g of groups) {
      for (const p of g.props) {
        expect(seen.has(p)).toBe(false);
        seen.add(p);
        expect(Math.floor(p.x / PROP_CHUNK)).toBe(g.cx);
        expect(Math.floor(p.z / PROP_CHUNK)).toBe(g.cz);
        expect(p.kind).toBe(g.kind);
      }
      total += g.props.length;
    }
    expect(total).toBe(w.props.length);
    expect(seen.size).toBe(w.props.length);
  });
});

describe("PropField", () => {
  const w = world();
  const vau = place("vau");

  it("monta pedaços uma vez, recorta por esfera e mexe só em `visible`", () => {
    const f = new PropField(w);
    expect(f.group.children.length).toBe(0); // nada montado antes de entrar no alcance
    f.update(vau.x, vau.z, 0);
    const built = [...f.group.children] as THREE.InstancedMesh[];
    expect(built.length).toBeGreaterThan(0);
    const visible = built.filter((m) => m.visible);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThanOrEqual(built.length);

    const m4 = new THREE.Matrix4();
    const v = new THREE.Vector3();
    let outside = 0;
    for (const m of built) {
      expect(m.frustumCulled).toBe(true);
      const s = m.boundingSphere;
      expect(s).not.toBeNull();
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, m4);
        v.setFromMatrixPosition(m4);
        if (!s || s.distanceToPoint(v) > 1e-3) outside++;
      }
    }
    expect(outside).toBe(0);

    // andar pra longe não cria nem remonta o que já existe; o que passou do alcance some
    const arrayBefore = built.map((m) => m.instanceMatrix.array);
    f.update(vau.x + 8, vau.z, 1);
    expect(f.group.children.length).toBeGreaterThanOrEqual(built.length);
    built.forEach((m, i) => expect(m.instanceMatrix.array).toBe(arrayBefore[i]));
    f.update(vau.x + 2000, vau.z, 2);
    expect(built.filter((m) => m.visible).length).toBe(0);
  });

  it("o miúdo some antes do que é grande, e o que balança traz o material de contorno", () => {
    const f = new PropField(w);
    f.update(vau.x, vau.z, 0);
    const meshes = f.group.children as THREE.InstancedMesh[];
    for (const m of meshes) {
      const geo = m.userData.geoMaterial as THREE.Material | undefined;
      if (geo) expect(geo).toBeInstanceOf(THREE.MeshNormalMaterial);
    }
    // um geoMaterial por material de cor
    const pairs = new Map<THREE.Material | THREE.Material[], Set<unknown>>();
    for (const m of meshes) {
      const set = pairs.get(m.material) ?? new Set();
      set.add(m.userData.geoMaterial);
      pairs.set(m.material, set);
    }
    for (const set of pairs.values()) expect(set.size).toBe(1);
    expect(PROP_RANGE.grass).toBeLessThan(PROP_RANGE.pine);
  });
});
