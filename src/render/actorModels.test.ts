import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ACTOR_GLOW, ACTOR_LOOKS, ActorModel, EYE_LONG, farTip, REST, TELL, WOLF_DRAW, wolfDrawScale, wolfWide, WOLF_EAR_GAP, WOLF_EAR_TIP, WOLF_SKULL_TOP, type ActorLook, type Pose } from "./actorModels";
import { NO_OUTLINE_LAYER } from "./obra";
import { accentRadius } from "./dragonModel";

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
  mixed: { stride: 2.2, moving: 0.6, attack: 0.3, hurt: 0.4, dead: 0.5, talk: 0.5, time: 3, dist: 12, look: 0.6, flank: -0.4, eyeTurn: 0.8, wide: 1.5, armed: 1 },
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

  it("sombras ligadas no sólido (menos o lobo) e desligadas no que brilha", () => {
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
        expect(mesh.castShadow).toBe(look !== "lobo"); // o lobo não entra no mapa de sombra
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
        m.pose({ stride: i * 0.05, moving: (i % 7) / 6, attack: (i % 11) / 10, hurt: (i % 5) / 4, dead: (i % 13) / 12, talk: (i % 3) / 2, time: i * 0.016, dist: i % 40, look: ((i % 9) - 4) / 4, flank: ((i % 5) - 2) / 5, eyeTurn: ((i % 7) - 3) / 2, wide: 1 + (i % 3) / 2, armed: i % 2 });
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

describe("lobo: silhueta que se lê", () => {
  const meshesOf = (m: ActorModel, joint: string): THREE.Mesh[] => meshes(m).filter((x) => x.parent === m.joints[joint]);
  /** Vértices de uma malha no espaço do mundo (a pose e a matriz já aplicadas). */
  const worldVerts = (mesh: THREE.Mesh): THREE.Vector3[] => {
    const pos = mesh.geometry.getAttribute("position");
    return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  };
  const rest = (): ActorModel => {
    const m = new ActorModel("lobo");
    m.pose(REST);
    m.group.updateMatrixWorld(true);
    return m;
  };

  it("a caixa do lobo tem comprimento de pelo menos 1,8 vez a altura do dorso", () => {
    const m = rest();
    const all = box(m, false);
    const back = new THREE.Box3();
    for (const mesh of meshesOf(m, "body")) back.union(new THREE.Box3().setFromObject(mesh, true));
    expect(all.max.z - all.min.z).toBeGreaterThanOrEqual(1.8 * back.max.y);
    expect(back.max.y).toBeGreaterThan(0.95); // lobo grande: cernelha perto de 1 m
  });

  it("as orelhas ficam acima do topo do crânio e bem separadas", () => {
    expect(WOLF_EAR_TIP).toBeGreaterThan(WOLF_SKULL_TOP + 0.2);
    const m = new ActorModel("lobo");
    const [head] = meshesOf(m, "neck");
    const v = Array.from({ length: head.geometry.getAttribute("position").count }, (_, i) => new THREE.Vector3().fromBufferAttribute(head.geometry.getAttribute("position"), i));
    const above = v.filter((p) => p.y > WOLF_SKULL_TOP + 1e-6);
    expect(Math.max(...above.map((p) => p.y))).toBeCloseTo(WOLF_EAR_TIP, 5);
    // nada acima do crânio perto do meio: são duas orelhas, uma de cada lado
    expect(above.some((p) => p.x > 0)).toBe(true);
    expect(above.some((p) => p.x < 0)).toBe(true);
    expect(Math.min(...above.map((p) => Math.abs(p.x)))).toBeGreaterThanOrEqual(WOLF_EAR_GAP);
  });

  it("a cabeça fica abaixo da cernelha na pose parada, com o focinho à frente do peito", () => {
    const m = rest();
    const back = new THREE.Box3();
    for (const mesh of meshesOf(m, "body")) back.union(new THREE.Box3().setFromObject(mesh, true));
    const [head] = meshesOf(m, "neck");
    // o crânio sem as orelhas: o que está no próprio nível do topo do crânio ou abaixo
    const local = head.geometry.getAttribute("position");
    const skull = worldVerts(head).filter((_, i) => local.getY(i) <= WOLF_SKULL_TOP + 1e-6);
    expect(Math.max(...skull.map((p) => p.y))).toBeLessThan(back.max.y - 0.1);
    expect(Math.min(...skull.map((p) => p.z))).toBeLessThan(back.min.z); // focinho passa da frente do peito
  });

  it("os dois olhos são de acento, fora do contorno, e crescem com a distância até um teto", () => {
    const m = new ActorModel("lobo");
    // dois olhos: uma malha igual em cada junta filha, uma de cada lado do plano do meio
    const eyes = [...meshesOf(m, "eyeL"), ...meshesOf(m, "eyeR")];
    expect(eyes).toHaveLength(2);
    for (const eye of eyes) {
      const mat = eye.material;
      expect(mat).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect((mat as THREE.MeshBasicMaterial).color.getHex()).toBe(ACTOR_GLOW);
      expect((mat as THREE.MeshBasicMaterial).fog).toBe(false);
      expect(eye.layers.mask).toBe(1 << NO_OUTLINE_LAYER);
      expect(eye.castShadow).toBe(false);
    }
    expect(eyes[0].geometry).toBe(eyes[1].geometry);
    m.pose({ ...REST, dist: 0 });
    expect(m.joints.eyeL.position.x).toBeLessThan(-0.9);
    expect(m.joints.eyeR.position.x).toBe(-m.joints.eyeL.position.x);
    const size = (dist: number): number => {
      m.pose({ ...REST, dist });
      return m.joints.eyes.scale.y;
    };
    expect(size(0)).toBeCloseTo(0.03, 5); // sem câmera: tamanho real
    // de perto encolhe com a distância, com um piso: no raio real, a 1 m o olho eram 4 x 2 células de acento.
    // (rodada 15: o raio por metro desceu de 0,016 pra 0,0087. Com 0,016 o olho tinha 2,4 x 1,5 células e saía em
    // bloco de 2 x 2 ou 3 x 2; a crítica de arte pediu olho de UMA célula, e o filtro agora dá a célula dona de um
    // brilho pequeno mesmo quando ele cai dividido entre vizinhas: ver ACCENT_PEAK em obra.ts)
    expect(size(1.5)).toBeCloseTo(0.0087 * 1.5, 5);
    expect(size(1)).toBeLessThan(0.03);
    expect(size(0.3)).toBeCloseTo(0.012, 5);
    expect(size(30)).toBeGreaterThan(size(10));
    expect(size(10)).toBeGreaterThan(size(3));
    // a 10 m (célula de 6,6 px, ~0,133 m de largura): entre 1 e 1,6 célula de diâmetro (era "mais de 0,25 m", quase 2)
    expect(size(10) * 2).toBeGreaterThan(0.133);
    expect(size(10) * 2).toBeLessThan(0.213);
    // ao longe o raio da junta desconta o lobo desenhado maior (antes o teste media a junta e esquecia o ×2 do
    // grupo: o olho real a 30 m tinha 1,9 m, três células, e o par tapava o corpo). O que vale é o diâmetro NA
    // TELA: a 30 m (célula de 6,6 × 11 px, ~0,4 × 0,67 m) fica entre 1 e 2 células de altura, o que ainda sai em bloco
    const real30 = size(30) * 2 * wolfDrawScale(30);
    expect(real30).toBeGreaterThan(0.67);
    expect(real30).toBeLessThan(1.34);
    // e os dois olhos se juntam: o par inteiro cabe em ~3 células de largura (era 9), sem vão entre eles
    m.pose({ ...REST, dist: 30 });
    const gap = m.joints.eyeR.position.x;
    expect(gap).toBeLessThan(1); // meia-distância menor que o raio: os discos se sobrepõem
    // (o olho não alarga mais com o corpo: a base do pescoço desfaz a escala lateral, então a junta é uniforme)
    const pair = (2 * gap + 2) * m.joints.eyes.scale.x * wolfDrawScale(30);
    expect(pair).toBeLessThan(0.4 * 3.2);
    expect(m.joints.eyes.scale.x).toBeCloseTo(m.joints.eyes.scale.y, 10);
    expect(wolfWide(5)).toBe(1);
    expect(wolfWide(40)).toBe(2);
    expect(size(5000)).toBeLessThanOrEqual(0.5);
    m.pose({ ...REST, dead: 1 });
    expect(m.joints.eyes.visible).toBe(false);
  });

  it("o lobo alargado de longe não cisalha: corpo e olhos têm eixos ortogonais com qualquer flanco e cabeça virada", () => {
    // a escala lateral morava no grupo, com a raiz girando o flanco lá dentro: escala não uniforme no pai com
    // rotação no filho é cisalhamento (o lobo que espreita de lado a mais de 24 m saía torto e comprido)
    const m = new ActorModel("lobo");
    const cols = (o: THREE.Object3D): THREE.Vector3[] => {
      const e = o.matrixWorld.elements;
      return [new THREE.Vector3(e[0], e[1], e[2]), new THREE.Vector3(e[4], e[5], e[6]), new THREE.Vector3(e[8], e[9], e[10])];
    };
    for (const flank of [0, 0.6, 1.2, -1.2]) {
      m.group.rotation.y = 0.7;
      m.group.scale.setScalar(wolfDrawScale(30));
      m.pose({ ...REST, dist: 15, flank, look: flank + 0.5, eyeTurn: 0.4, wide: wolfWide(30), moving: 0.5, stride: 1.3 });
      m.group.updateMatrixWorld(true);
      for (const name of ["body", "eyes", "neck"]) {
        const [x, y, z] = cols(m.joints[name]).map((v) => v.clone().normalize());
        expect(Math.abs(x.dot(y)), `${name} x·y flanco ${flank}`).toBeLessThan(1e-6);
        expect(Math.abs(x.dot(z)), `${name} x·z flanco ${flank}`).toBeLessThan(1e-6);
        expect(Math.abs(y.dot(z)), `${name} y·z flanco ${flank}`).toBeLessThan(1e-6);
      }
      // o corpo alarga no eixo DELE (x da junta), e só o corpo: pescoço e olhos seguem sem alargar
      const [bx, by] = cols(m.joints.body);
      expect(bx.length() / by.length()).toBeCloseTo(wolfWide(30), 6);
      const [nx, ny] = cols(m.joints.neck);
      expect(nx.length() / ny.length()).toBeCloseTo(1, 6);
      const [ex, ey] = cols(m.joints.eyes);
      expect(ex.length() / ey.length()).toBeCloseTo(1, 6);
    }
  });

  it("o olho do lobo é um cone aberto: nenhuma face olha pra trás, e sobra face pra quem o vê de lado", () => {
    const [eye] = meshesOf(new ActorModel("lobo"), "eyeL");
    const g = eye.geometry.index ? eye.geometry.toNonIndexed() : eye.geometry;
    const pos = g.getAttribute("position");
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    let side = 0;
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      const n = b.sub(a).cross(c.sub(a)).normalize();
      // a frente do lobo é −z: face com normal pra +z seria vista por quem está atrás dele
      expect(n.z).toBeLessThan(0);
      if (Math.abs(n.x) > 0.5) side++;
    }
    expect(side).toBeGreaterThan(0);
    expect(EYE_LONG).toBeGreaterThanOrEqual(1); // de lado, o triângulo tem pelo menos um raio de fundo
  });

  it("nenhuma malha do lobo projeta sombra no mapa de sombra", () => {
    const m = new ActorModel("lobo");
    for (const mesh of meshes(m)) expect(mesh.castShadow).toBe(false);
  });

  it("de frente, as patas dianteiras deixam um vão entre elas", () => {
    const m = rest();
    const l = new THREE.Box3().setFromObject(m.joints.kneeFL, true);
    const r = new THREE.Box3().setFromObject(m.joints.kneeFR, true);
    expect(r.min.x - l.max.x).toBeGreaterThan(0.2);
  });

  it("espreitando, o corpo gira de lado e a cabeça fica virada pro alvo", () => {
    const m = new ActorModel("lobo");
    const heading = (flank: number, look: number): number => {
      m.pose({ ...REST, flank, look });
      m.group.updateMatrixWorld(true);
      // direção em que o focinho aponta, no plano do chão, relativa ao -z do bicho (yaw do grupo = 0)
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      m.joints.neck.getWorldPosition(a);
      m.joints.jaw.getWorldPosition(b);
      return Math.atan2(-(b.x - a.x), -(b.z - a.z));
    };
    const bodyYaw = (flank: number): number => {
      m.pose({ ...REST, flank });
      m.group.updateMatrixWorld(true);
      const f = new THREE.Vector3();
      const t = new THREE.Vector3();
      m.joints.neck.getWorldPosition(f);
      m.joints.tail.getWorldPosition(t);
      return Math.atan2(-(f.x - t.x), -(f.z - t.z));
    };
    expect(Math.abs(bodyYaw(-0.8) - bodyYaw(0))).toBeGreaterThan(0.6); // o corpo gira
    // a cabeça compensa: com o corpo girado -0.8 e o alvo a -0.2 do rumo original, o focinho fica perto de -0.2
    expect(Math.abs(heading(-0.8, -0.2) - -0.2)).toBeLessThan(0.15);
    // sem alvo e sem giro, tudo reto
    expect(Math.abs(heading(0, 0))).toBeLessThan(0.05);
  });

  // (eram 13: os dois olhos numa malha só. Viraram duas pra poderem se juntar ao longe; custa 1 chamada por lobo)
  it("tem 14 malhas: o corpo, a cabeça, a mandíbula, a cauda, os dois olhos e oito segmentos de pata", () => {
    expect(meshes(new ActorModel("lobo"))).toHaveLength(14);
  });
});

describe("lobo: tamanho do desenho pela distância", () => {
  it("de perto é um lobo grande; a 24 m ou mais é desenhado com o dobro, e cresce sem pulo entre os dois", () => {
    expect(wolfDrawScale(0)).toBeCloseTo(WOLF_DRAW.near, 5);
    expect(wolfDrawScale(WOLF_DRAW.to)).toBeCloseTo(WOLF_DRAW.far, 5);
    expect(wolfDrawScale(200)).toBeCloseTo(WOLF_DRAW.far, 5);
    let last = wolfDrawScale(0);
    for (let d = 1; d <= 30; d++) {
      const s2 = wolfDrawScale(d);
      expect(s2).toBeGreaterThanOrEqual(last);
      expect(s2 - last).toBeLessThan(0.08);
      last = s2;
    }
  });

  it("a 20 m o lobo desenhado tem pelo menos 2,5 linhas de texto de altura (sem o aumento eram 1,4; 45 linhas, campo de visão de 72°)", () => {
    const rowsPerMetre = (d: number): number => 45 / (2 * d * Math.tan((72 * Math.PI) / 360));
    expect(0.9 * wolfDrawScale(20) * rowsPerMetre(20)).toBeGreaterThanOrEqual(2.5);
  });
});

describe("aviso do golpe armado (TELL): um ponto de brasa com dono, não um aro", () => {
  const HUMANS: ActorLook[] = ACTOR_LOOKS.filter((l) => l !== "lobo");
  const tell = (m: ActorModel): THREE.Object3D => {
    const t = m.group.getObjectByName("tell");
    if (!t) throw new Error("sem a junta do aviso");
    return t;
  };

  it("toda gente tem a junta do aviso, apagada em repouso e sem peso na caixa do corpo", () => {
    for (const look of HUMANS) {
      const m = new ActorModel(look);
      const t = tell(m);
      expect(t.visible, look).toBe(false);
      expect(t.scale.x, look).toBe(0);
      // a brasa é malha de brilho fora do passe de contorno, como os olhos do lobo
      const mesh = t.children[0] as THREE.Mesh;
      expect(mesh.layers.mask, look).toBe(1 << NO_OUTLINE_LAYER);
      expect((mesh.material as THREE.MeshBasicMaterial).color.getHex(), look).toBe(ACTOR_GLOW);
    }
  });

  it("acende só com o golpe armado e vivo, com raio que cresce com a distância entre min e max", () => {
    const m = new ActorModel("bandido");
    m.pose({ ...REST, armed: 1, dist: 20 });
    expect(tell(m).visible).toBe(true);
    expect(tell(m).scale.x).toBeCloseTo(accentRadius(20, TELL.min, TELL.k, TELL.max), 9);
    // ~2 células de largura a qualquer distância: o diâmetro em pixels (2r/d × 495) fica entre 1,5 e 2,5 células de 6,6 px
    for (const d of [6, 12, 20, 30]) {
      m.pose({ ...REST, armed: 1, dist: d });
      const cells = ((2 * tell(m).scale.x) / d) * 495 / 6.6;
      expect(cells, `${d} m`).toBeGreaterThan(1.5);
      expect(cells, `${d} m`).toBeLessThan(2.5);
    }
    m.pose({ ...REST, armed: 1, dist: 0 });
    expect(tell(m).scale.x).toBe(TELL.min);
    m.pose({ ...REST, armed: 1, dist: 400 });
    expect(tell(m).scale.x).toBe(TELL.max);
    m.pose({ ...REST, armed: 1, dead: 1, dist: 20 });
    expect(tell(m).visible).toBe(false);
    m.pose({ ...REST, armed: 0, dist: 20 });
    expect(tell(m).visible).toBe(false);
    expect(tell(m).scale.x).toBe(0);
  });

  it("mora na ponta da arma: longe da mão de quem tem arma comprida, e sempre dentro da peça", () => {
    for (const look of ["bandido", "chefe", "guardiao"] as const) {
      const t = tell(new ActorModel(look));
      expect(t.parent?.name === "handR" || t.parent?.name === "handL", look).toBe(true);
      expect(t.position.length(), look).toBeGreaterThan(0.3);
    }
    const g = new THREE.BoxGeometry(0.2, 2, 0.2).translate(0, -1, 0);
    const tip = farTip(g);
    // o vértice mais longe da origem é um canto do fundo da caixa, puxado TELL.back pra dentro
    expect(tip[1]).toBeCloseTo(-2 * TELL.back, 6);
    expect(Math.abs(tip[0])).toBeCloseTo(0.1 * TELL.back, 6);
    expect(farTip(null)).toEqual([0, 0, 0]);
  });

  it("no lobo o aviso são os olhos: crescem TELL.eye com o golpe armado", () => {
    const m = new ActorModel("lobo");
    const eyes = m.group.getObjectByName("eyes");
    if (!eyes) throw new Error("sem olhos");
    m.pose({ ...REST, dist: 10, attack: 0 });
    const calm = eyes.scale.x;
    m.pose({ ...REST, dist: 10, attack: 0, armed: 1 });
    expect(eyes.scale.x / calm).toBeCloseTo(1 + TELL.eye, 9);
  });
});
