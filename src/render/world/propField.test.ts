import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { place } from "../../lib/world/layout";
import { world } from "../../lib/world/world";
import { PROP_FAR_KINDS } from "../props";
import { FOREST_DENSE } from "../../lib/world/signReach";
import { forestAt } from "../../lib/world/terrain";
import { castsShadow, DEPTH_BY_INSTANCE, FAR_ENTER, FAR_EXIT, groupProps, PROP_CHUNK, PROP_FAR_CELL, PropField, PROP_RANGE, TREES, wantsFar } from "./propField";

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
  }, 30_000); // o mundo tem centenas de milhares de props: com a máquina carregada passa dos 5 s padrão

  it("árvore em mata densa não projeta sombra; a de borda e de campo projeta, e o grupo conta quantas projetam", () => {
    let dense = 0;
    let open = 0;
    let mixed = 0;
    const keys = new Set<string>();
    for (const g of groups) {
      expect(g.casting).toBe(g.props.filter((p) => castsShadow(p)).length);
      if (!TREES.has(g.kind)) {
        // fora as árvores, o grupo é de um jeito só: todas projetam ou nenhuma
        expect(g.casting === 0 || g.casting === g.props.length).toBe(true);
        continue;
      }
      if (g.casting > 0 && g.casting < g.props.length) mixed++;
      for (const p of g.props) {
        expect(forestAt(p.x, p.z) > FOREST_DENSE).toBe(!castsShadow(p));
        if (castsShadow(p)) open++;
        else dense++;
      }
      // quem projeta não entra na chave: um grupo por (célula, tipo, variante), sem malha a mais por quadro
      const far = `${Math.floor(g.props[0].x / PROP_FAR_CELL)},${Math.floor(g.props[0].z / PROP_FAR_CELL)}`;
      const key = `${far},${g.kind},${g.variant}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
    // há grupo misto (a borda da mata corta a célula): é pra ele que existe a profundidade por instância
    expect(mixed).toBeGreaterThan(100);
    // a mata densa tem a maior parte das árvores, mas sobra árvore solta com sombra pra assentar no chão
    expect(dense).toBeGreaterThan(open);
    expect(open).toBeGreaterThan(500);
    // pedra, tronco caído e arbusto projetam em qualquer lugar; capim nunca
    expect(castsShadow({ kind: "boulder", x: 240, z: -15 })).toBe(true);
    expect(castsShadow({ kind: "grass", x: 0, z: 0 })).toBe(false);
  }, 30_000);

  it("os tipos com versão distante se dividem em células de 64 m; os outros ficam no pedaço", () => {
    let far = 0;
    for (const g of groups) {
      const side = PROP_FAR_KINDS.has(g.kind) ? PROP_FAR_CELL : PROP_CHUNK;
      expect(g.maxX - g.minX).toBeLessThan(side);
      expect(g.maxZ - g.minZ).toBeLessThan(side);
      if (PROP_FAR_KINDS.has(g.kind)) {
        far++;
        // a célula cabe inteira dentro do pedaço que a indexa
        expect(Math.floor(g.minX / PROP_CHUNK)).toBe(g.cx);
        expect(Math.floor(g.maxX / PROP_CHUNK)).toBe(g.cx);
      }
    }
    expect(far).toBeGreaterThan(0);
    expect(PROP_CHUNK % PROP_FAR_CELL).toBe(0);
  }, 30_000);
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

  it("grupo misto: a sombra é decidida por instância (atributo `casts`), sem dividir a malha", () => {
    const f = new PropField(w);
    f.update(240, -15, 0); // miolo de mata densa, com borda dentro do alcance
    const built = [...f.group.children] as THREE.InstancedMesh[];
    const m4 = new THREE.Matrix4();
    const v = new THREE.Vector3();
    let mixed = 0;
    for (const m of built) {
      const flags = m.geometry.getAttribute("casts");
      if (!flags) {
        expect(m.customDepthMaterial).toBeUndefined();
        continue;
      }
      mixed++;
      expect(flags).toBeInstanceOf(THREE.InstancedBufferAttribute);
      expect(flags.count).toBe(m.count);
      expect(m.castShadow).toBe(true);
      expect(m.customDepthMaterial).toBe(DEPTH_BY_INSTANCE);
      let on = 0;
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, m4);
        v.setFromMatrixPosition(m4);
        // só árvore tem grupo misto: projeta quem está fora da mata densa
        expect(flags.getX(i)).toBe(forestAt(v.x, v.z) > FOREST_DENSE ? 0 : 1);
        on += flags.getX(i);
      }
      expect(on).toBeGreaterThan(0);
      expect(on).toBeLessThan(m.count);
    }
    expect(mixed).toBeGreaterThan(0);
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

describe("wantsFar (histerese do nível de detalhe)", () => {
  it("limiares coerentes e todo tipo de alcance longo tem versão distante", () => {
    expect(FAR_EXIT).toBeLessThan(FAR_ENTER);
    expect(FAR_ENTER).toBeLessThan(Math.min(...[...PROP_FAR_KINDS].map((k) => PROP_RANGE[k])));
    for (const [kind, range] of Object.entries(PROP_RANGE)) {
      expect(PROP_FAR_KINDS.has(kind as keyof typeof PROP_RANGE)).toBe(range >= 260);
    }
  });

  it("perto = cheio, longe = simples, nos dois sentidos", () => {
    expect(wantsFar(0, false)).toBe(false);
    expect(wantsFar(0, true)).toBe(false);
    expect(wantsFar(FAR_ENTER + 1, false)).toBe(true);
    expect(wantsFar(FAR_ENTER + 1, true)).toBe(true);
    expect(wantsFar(FAR_EXIT - 1, true)).toBe(false);
    expect(wantsFar(FAR_EXIT - 1, false)).toBe(false);
  });

  it("entre os limiares vale o estado anterior (não pisca)", () => {
    const mid = (FAR_ENTER + FAR_EXIT) / 2;
    expect(wantsFar(mid, false)).toBe(false);
    expect(wantsFar(mid, true)).toBe(true);
    // nos limiares (inclusive) ainda não troca; um passo além, troca
    expect(wantsFar(FAR_ENTER, false)).toBe(false);
    expect(wantsFar(FAR_ENTER + 0.01, false)).toBe(true);
    expect(wantsFar(FAR_EXIT + 0.01, true)).toBe(true);
    expect(wantsFar(FAR_EXIT, true)).toBe(false);
    // oscilar dentro da faixa nunca troca
    let far = false;
    for (let d = FAR_EXIT + 1; d < FAR_ENTER; d += 0.5) far = wantsFar(d, far);
    expect(far).toBe(false);
    far = true;
    for (let d = FAR_ENTER - 1; d > FAR_EXIT; d -= 0.5) far = wantsFar(d, far);
    expect(far).toBe(true);
  });
});

describe("PropField: nível distante", () => {
  const w = world();
  const vau = place("vau");

  /** Pares (cheio, simples) que dividem as mesmas matrizes de instância. */
  const pairs = (f: PropField): { near: THREE.InstancedMesh; far: THREE.InstancedMesh }[] => {
    const byMatrix = new Map<THREE.InstancedBufferAttribute, THREE.InstancedMesh[]>();
    for (const m of f.group.children as THREE.InstancedMesh[]) {
      const list = byMatrix.get(m.instanceMatrix) ?? [];
      list.push(m);
      byMatrix.set(m.instanceMatrix, list);
    }
    const out: { near: THREE.InstancedMesh; far: THREE.InstancedMesh }[] = [];
    for (const list of byMatrix.values()) {
      if (list.length !== 2) continue;
      const [near, far] = list; // o cheio é sempre montado antes
      out.push({ near, far });
    }
    return out;
  };

  it("longe monta a versão simples (mais leve, mesmas matrizes/materiais/camadas/sombra) e só uma aparece", () => {
    const f = new PropField(w);
    f.update(vau.x, vau.z, 0);
    const ps = pairs(f);
    expect(ps.length).toBeGreaterThan(0);
    for (const { near, far } of ps) {
      const tris = (m: THREE.InstancedMesh): number => m.geometry.getAttribute("position").count / 3;
      expect(tris(far)).toBeLessThan(tris(near));
      expect(far.count).toBe(near.count);
      expect(far.instanceColor).toBe(near.instanceColor);
      expect(far.material).toBe(near.material);
      expect(far.userData.geoMaterial).toBe(near.userData.geoMaterial);
      expect(far.layers.mask).toBe(near.layers.mask);
      expect(far.castShadow).toBe(near.castShadow);
      expect(far.customDepthMaterial).toBe(near.customDepthMaterial);
      expect(far.geometry.getAttribute("casts")).toBe(near.geometry.getAttribute("casts"));
      expect(far.receiveShadow).toBe(near.receiveShadow);
      expect(far.frustumCulled).toBe(true);
      expect(far.boundingSphere).not.toBeNull();
      expect(far.boundingSphere?.radius).toBeCloseTo(near.boundingSphere?.radius ?? -1, 6);
      expect(near.visible && far.visible).toBe(false);
    }
    expect(ps.some((p) => p.far.visible)).toBe(true);
  });

  it("andar pra longe esconde as duas; as matrizes não são reescritas", () => {
    const f = new PropField(w);
    f.update(vau.x, vau.z, 0);
    const ps = pairs(f);
    const before = ps.map((p) => p.near.instanceMatrix.array);
    f.update(vau.x + 8, vau.z, 1);
    ps.forEach((p, i) => {
      expect(p.near.instanceMatrix.array).toBe(before[i]);
      expect(p.far.instanceMatrix.array).toBe(before[i]);
    });
    f.update(vau.x + 3000, vau.z, 2);
    for (const { near, far } of ps) expect(near.visible || far.visible).toBe(false);
  });

  it("uma floresta larga troca de modelo por célula: o canto perto fica cheio e o longe fica simples, no mesmo pedaço", () => {
    const props = [];
    for (let x = 4; x < 120; x += 16) props.push({ kind: "pine", x, y: 0, z: 0, rot: 0, s: 1 } as const);
    const f = new PropField({ props });
    f.update(-100, 0, 0); // o jogador 100 m antes do pedaço: a ponta dele está perto, o resto passa de FAR_ENTER
    const meshes = f.group.children as THREE.InstancedMesh[];
    const tris = (m: THREE.InstancedMesh): number => m.geometry.getAttribute("position").count / 3;
    const shown = meshes.filter((m) => m.visible);
    const nearX = (m: THREE.InstancedMesh): number => (m.boundingSphere?.center.x ?? 0);
    const full = shown.filter((m) => tris(m) > 40);
    const simple = shown.filter((m) => tris(m) <= 40);
    expect(full.length).toBeGreaterThan(0);
    expect(simple.length).toBeGreaterThan(0);
    // todo o cheio está mais perto que todo o simples
    expect(Math.max(...full.map(nearX))).toBeLessThan(Math.min(...simple.map(nearX)));
  });

  it("um pinheiro isolado: cheio perto, simples longe, com histerese ao andar", () => {
    const pine = { kind: "pine", x: 0, y: 0, z: 0, rot: 0, s: 1 } as const;
    const f = new PropField({ props: [pine] });
    const state = (): "near" | "far" | "none" => {
      const meshes = f.group.children as THREE.InstancedMesh[];
      const visible = meshes.filter((m) => m.visible);
      expect(visible.length).toBeLessThanOrEqual(1); // nunca as duas juntas
      if (visible.length === 0) return "none";
      const tris = (m: THREE.InstancedMesh): number => m.geometry.getAttribute("position").count / 3;
      return tris(visible[0]) > 40 ? "near" : "far";
    };
    const at = (d: number, t: number): "near" | "far" | "none" => {
      f.update(d, 0, t);
      return state();
    };
    expect(at(50, 0)).toBe("near");
    expect(f.group.children.length).toBe(1); // a simples só nasce quando precisa
    expect(at(FAR_ENTER - 5, 1)).toBe("near"); // abaixo do limiar de ida
    expect(at(FAR_ENTER + 5, 2)).toBe("far");
    expect(f.group.children.length).toBe(2);
    const mid = (FAR_ENTER + FAR_EXIT) / 2;
    expect(at(mid, 3)).toBe("far"); // na faixa de histerese continua simples
    expect(at(FAR_EXIT - 5, 4)).toBe("near");
    expect(at(mid + 2, 5)).toBe("near"); // e na faixa continua cheio
    expect(at(FAR_ENTER + 5, 6)).toBe("far");
    expect(f.group.children.length).toBe(2); // sem remontar
    expect(at(PROP_RANGE.pine + 50, 7)).toBe("none");
  });
});
