import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ACTOR_GLOW, ACTOR_LOOKS, ActorModel, REST, type ActorLook, type Pose } from "./actorModels";

const BUDGET: Record<ActorLook, number> = {
  ancia: 900,
  ferreiro: 900,
  taverneira: 900,
  cacador: 900,
  pescadora: 900,
  vigia: 900,
  mineiro: 900,
  aldea: 900,
  aldeao: 900,
  guarda: 900,
  bandido: 900,
  arqueiro: 900,
  chefe: 900,
  morto: 900,
  lobo: 700,
  guardiao: 1500,
};

const POSES: Record<string, Pose> = {
  walking: { ...REST, moving: 1, stride: 0.9, time: 1.3 },
  attack05: { ...REST, attack: 0.5, time: 0.4 },
  attack1: { ...REST, attack: 1 },
  dead: { ...REST, dead: 1 },
  talk: { ...REST, talk: 1, time: 0.7 },
  hurt: { ...REST, hurt: 1 },
  mixed: { stride: 2.2, moving: 0.6, attack: 0.3, hurt: 0.4, dead: 0.5, talk: 0.5, time: 3 },
};

function meshes(m: ActorModel): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  m.group.traverse((o) => {
    if (o instanceof THREE.Mesh) out.push(o);
  });
  return out;
}

function triangles(m: ActorModel): number {
  return meshes(m).reduce((n, x) => n + x.geometry.getAttribute("position").count / 3, 0);
}

/** Caixa das peças de corpo (sem o que está na mão), em metros. */
function box(m: ActorModel, withHeld: boolean): THREE.Box3 {
  m.group.updateMatrixWorld(true);
  const b = new THREE.Box3();
  for (const mesh of meshes(m)) {
    if (!withHeld && mesh.userData.held === true) continue;
    b.union(new THREE.Box3().setFromObject(mesh, true));
  }
  return b;
}

function geometryIds(m: ActorModel): string[] {
  const ids = new Set<string>();
  m.group.traverse((o) => {
    if (o instanceof THREE.Mesh) ids.add(o.geometry.uuid);
  });
  return [...ids].sort();
}

function jointMatrices(m: ActorModel): number[][] {
  m.group.updateMatrixWorld(true);
  return Object.values(m.joints).map((j) => {
    j.updateMatrix();
    return [...j.matrix.elements];
  });
}

describe("ACTOR_LOOKS", () => {
  it("lista as 16 aparências sem repetir", () => {
    expect(ACTOR_LOOKS).toHaveLength(16);
    expect(new Set(ACTOR_LOOKS).size).toBe(16);
  });
});

describe.each(ACTOR_LOOKS)("%s", (look) => {
  it("monta dentro do orçamento de triângulos", () => {
    const m = new ActorModel(look);
    expect(m.look).toBe(look);
    expect(meshes(m).length).toBeGreaterThan(8);
    const t = triangles(m);
    expect(t).toBeGreaterThan(100);
    expect(t).toBeLessThanOrEqual(BUDGET[look]);
  });

  it("tem atributos consistentes e sem NaN", () => {
    const m = new ActorModel(look);
    for (const mesh of meshes(m)) {
      const g = mesh.geometry;
      expect(g.index).toBeNull();
      const pos = g.getAttribute("position");
      const nor = g.getAttribute("normal");
      const col = g.getAttribute("color");
      expect(pos.itemSize).toBe(3);
      expect(nor.itemSize).toBe(3);
      expect(col.itemSize).toBe(3);
      expect(nor.count).toBe(pos.count);
      expect(col.count).toBe(pos.count);
      expect(pos.count % 3).toBe(0);
      const all = [pos.array, nor.array, col.array];
      expect(all.every((arr) => arr.every((v) => Number.isFinite(v)))).toBe(true);
      expect(col.array.every((v) => v >= 0 && v <= 1)).toBe(true);
    }
  });

  it("em repouso fica sobre o chão e tem a altura declarada", () => {
    const m = new ActorModel(look);
    m.pose(REST);
    const body = box(m, false);
    expect(body.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(body.max.y).toBeGreaterThanOrEqual(m.height * 0.85);
    expect(body.max.y).toBeLessThanOrEqual(m.height * 1.15);
    // o que está na mão (lança, cajado) pode passar da cabeça, mas não vira outro bicho
    const all = box(m, true);
    expect(all.min.y).toBeGreaterThanOrEqual(-0.05);
    expect(all.max.y).toBeLessThanOrEqual(m.height * 1.4);
  });

  it("não deixa nenhuma transformação inválida em várias poses", () => {
    const m = new ActorModel(look);
    for (const p of Object.values(POSES)) {
      m.pose(p);
      m.group.updateMatrixWorld(true);
      m.group.traverse((o) => {
        expect(o.matrixWorld.elements.every((v) => Number.isFinite(v))).toBe(true);
      });
    }
  });

  it("andar mexe pelo menos uma junta em relação ao repouso", () => {
    const m = new ActorModel(look);
    m.pose(REST);
    const before = jointMatrices(m);
    m.pose(POSES.walking);
    const after = jointMatrices(m);
    const moved = before.filter((e, i) => e.some((v, k) => Math.abs(v - after[i][k]) > 1e-4));
    expect(moved.length).toBeGreaterThanOrEqual(4);
  });

  it("é determinístico: a mesma pose dá as mesmas transformações", () => {
    const m = new ActorModel(look);
    m.pose(POSES.mixed);
    const a = jointMatrices(m);
    m.pose(POSES.attack1);
    m.pose(POSES.mixed);
    expect(jointMatrices(m)).toEqual(a);
  });

  it("caído, o topo fica abaixo de 45% da altura e nada afunda mais de 15 cm", () => {
    const m = new ActorModel(look);
    m.pose(POSES.dead);
    const b = box(m, true);
    expect(b.max.y).toBeLessThan(m.height * 0.45);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.15);
    m.pose(REST);
    expect(box(m, false).min.y).toBeGreaterThanOrEqual(-0.05);
  });

  it("duas instâncias dividem as geometrias e os materiais", () => {
    const a = new ActorModel(look);
    const b = new ActorModel(look);
    const ma = meshes(a);
    const mb = meshes(b);
    expect(mb).toHaveLength(ma.length);
    ma.forEach((x, i) => {
      expect(mb[i].geometry).toBe(x.geometry);
      expect(mb[i].material).toBe(x.material);
    });
    expect(a.group).not.toBe(b.group);
  });

  it("sombras ligadas no sólido e desligadas no que brilha", () => {
    const m = new ActorModel(look);
    for (const mesh of meshes(m)) {
      const mat = mesh.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        expect(mat.color.getHex()).toBe(ACTOR_GLOW);
        expect(mat.fog).toBe(false);
        expect(mesh.castShadow).toBe(false);
        expect(mesh.receiveShadow).toBe(false);
      } else {
        expect(mat).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect((mat as THREE.MeshLambertMaterial).vertexColors).toBe(true);
        expect(mesh.castShadow).toBe(true);
        expect(mesh.receiveShadow).toBe(true);
      }
    }
  });

  it("mil chamadas de pose não criam geometria nova", () => {
    const m = new ActorModel(look);
    const before = geometryIds(m);
    let created = 0;
    const origSet = THREE.BufferGeometry.prototype.setAttribute;
    THREE.BufferGeometry.prototype.setAttribute = function (this: THREE.BufferGeometry, ...args: Parameters<typeof origSet>) {
      created++;
      return origSet.apply(this, args);
    };
    try {
      for (let i = 0; i < 1000; i++) {
        m.pose({ stride: i * 0.05, moving: (i % 7) / 6, attack: (i % 11) / 10, hurt: (i % 5) / 4, dead: (i % 13) / 12, talk: (i % 3) / 2, time: i * 0.016 });
      }
    } finally {
      THREE.BufferGeometry.prototype.setAttribute = origSet;
    }
    expect(created).toBe(0);
    expect(geometryIds(m)).toEqual(before);
  });

  it("dispose tira da cena sem descartar a geometria compartilhada", () => {
    const parent = new THREE.Group();
    const a = new ActorModel(look);
    const geo = meshes(a)[0].geometry;
    parent.add(a.group);
    a.dispose();
    expect(parent.children).toHaveLength(0);
    expect(geo.getAttribute("position").count).toBeGreaterThan(0);
    expect(() => new ActorModel(look)).not.toThrow();
  });
});

describe("frente em -z", () => {
  it.each(["bandido", "chefe", "guardiao"] as const)("%s: a mão da arma vai pra frente no golpe", (look) => {
    const m = new ActorModel(look);
    m.pose(POSES.attack1);
    m.group.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    m.joints.handR.getWorldPosition(p);
    expect(p.z).toBeLessThan(0);
  });

  it("lobo: a cabeça fica à frente (-z) da cauda, de pé e andando", () => {
    const m = new ActorModel("lobo");
    for (const pose of [REST, POSES.walking]) {
      m.pose(pose);
      m.group.updateMatrixWorld(true);
      const head = new THREE.Vector3();
      const tail = new THREE.Vector3();
      m.joints.neck.getWorldPosition(head);
      m.joints.tail.getWorldPosition(tail);
      expect(head.z).toBeLessThan(tail.z);
    }
  });

  it.each(ACTOR_LOOKS.filter((l) => l !== "lobo"))("%s: o rosto (nariz) aponta pra -z", (look) => {
    const m = new ActorModel(look);
    m.pose(REST);
    m.group.updateMatrixWorld(true);
    const head = meshes(m).find((x) => x.parent === m.joints.head);
    expect(head).toBeDefined();
    const b = new THREE.Box3().setFromObject(head as THREE.Mesh, true);
    const c = new THREE.Vector3();
    m.joints.head.getWorldPosition(c);
    // a maior parte do volume da cabeça (sem o cabelo/trança atrás) fica à frente do pivô do pescoço ou colada nele
    expect(b.min.z).toBeLessThan(c.z - 0.05);
  });
});

describe("pose", () => {
  it("o golpe do arqueiro puxa a mão direita pra perto do rosto e levanta o arco", () => {
    const m = new ActorModel("arqueiro");
    m.pose(REST);
    m.group.updateMatrixWorld(true);
    const l0 = new THREE.Vector3();
    m.joints.handL.getWorldPosition(l0);
    m.pose({ ...REST, attack: 1 });
    m.group.updateMatrixWorld(true);
    const l1 = new THREE.Vector3();
    const r1 = new THREE.Vector3();
    const h = new THREE.Vector3();
    m.joints.handL.getWorldPosition(l1);
    m.joints.handR.getWorldPosition(r1);
    m.joints.head.getWorldPosition(h);
    expect(l1.y).toBeGreaterThan(l0.y + 0.2);
    expect(l1.z).toBeLessThan(-0.3);
    expect(r1.distanceTo(h)).toBeLessThan(0.55);
  });

  it("o lobo agacha e depois estica: baixa a 0,6 e avança a 1", () => {
    const m = new ActorModel("lobo");
    const y = (p: Pose): number => {
      m.pose(p);
      return m.joints.body.position.y;
    };
    const z = (p: Pose): number => {
      m.pose(p);
      return m.joints.body.position.z;
    };
    expect(y({ ...REST, attack: 0.6 })).toBeLessThan(y(REST) - 0.15);
    expect(z({ ...REST, attack: 1 })).toBeLessThan(z(REST) - 0.3);
    m.pose({ ...REST, attack: 1 });
    expect(m.joints.jaw.rotation.x).toBeLessThan(-0.3);
  });

  it("morto e guardião se inclinam pra frente ao andar", () => {
    for (const look of ["morto", "guardiao"] as const) {
      const m = new ActorModel(look);
      m.pose(REST);
      const rest = m.joints.torso.rotation.x;
      m.pose({ ...REST, moving: 1 });
      expect(m.joints.torso.rotation.x).toBeLessThan(rest);
    }
  });

  it("dano joga o tronco pra trás", () => {
    const m = new ActorModel("vigia");
    m.pose(REST);
    const rest = m.joints.torso.rotation.x;
    m.pose({ ...REST, hurt: 1 });
    expect(m.joints.torso.rotation.x).toBeGreaterThan(rest + 0.2);
  });
});
