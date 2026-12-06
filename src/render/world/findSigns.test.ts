import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { finds, type FindKind } from "../../lib/world/finds";
import { allSites, WAYMARKS } from "../../lib/world/sites";
import { groundAt } from "../../lib/world/field";
import { TONE_DAY, TONE_NIGHT } from "../obra";
import { minors, MINOR_PIECE, MINOR_SIGN } from "../../lib/world/minor";
import { broadside, FindSigns, glintGeometry, sparkFlipped, SPARK_BLINK, RIBBON_W, SPARK_TALL, SMOKE_DAY, SMOKE_NIGHT, plumeDrift, plumeRadius, plumeRise, promisesSmoke, PUFF_THIN, puffRadius, PUFFS, SIGN_CALLS, SIGN_MIN_TOP, SPARK_RANGE, SKULL, TRI_BUDGET } from "./findSigns";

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

  it("a fumaça sai só de cabana cuja pista promete fumaça, e sobe bem acima da copa (28 m)", () => {
    for (const f of finds()) {
      const info = signs.info.find((i) => i.id === f.id);
      expect(info?.smoke, f.name).toBe(promisesSmoke(f));
    }
    const lit = signs.info.filter((i) => i.smoke);
    expect(lit.length).toBeGreaterThanOrEqual(2);
    for (const i of lit) expect(i.top).toBeGreaterThanOrEqual(28);
  });

  it("a fumaça é uma pluma, não um poste: sobe, deita no vento e desfia no fim", () => {
    const us = Array.from({ length: 21 }, (_, k) => k / 20);
    for (let k = 1; k < us.length; k++) {
      expect(plumeRise(us[k]), `sobe em ${us[k]}`).toBeGreaterThanOrEqual(plumeRise(us[k - 1]));
      expect(plumeDrift(us[k]), `deriva em ${us[k]}`).toBeGreaterThan(plumeDrift(us[k - 1]));
    }
    // metade de baixo mais em pé que deitada, metade de cima mais deitada que em pé
    expect(plumeRise(0.5) - plumeRise(0)).toBeGreaterThan(plumeDrift(0.5) - plumeDrift(0));
    expect(plumeDrift(1) - plumeDrift(0.5)).toBeGreaterThan(2 * (plumeRise(1) - plumeRise(0.5)));
    // fina na boca, gorda no meio, some no fim
    expect(plumeRadius(0)).toBe(0);
    expect(plumeRadius(1)).toBe(0);
    expect(plumeRadius(0.6)).toBeGreaterThan(2.5 * plumeRadius(0.1));
    // no fim os tufos se soltam: a distância entre vizinhos passa da soma dos raios
    const gap = (a: number, b: number): number => Math.hypot(plumeRise(b) - plumeRise(a), plumeDrift(b) - plumeDrift(a));
    const a = 1 - 1.5 / PUFFS;
    const b = 1 - 0.5 / PUFFS;
    expect(gap(a, b)).toBeGreaterThan(plumeRadius(a) * 0.8 + plumeRadius(b) * 0.8);
  });

  it("a pluma sobe em baforadas: tufo sim, tufo não, o raio cai (uma barra de tufos iguais lia como fita preta no céu)", () => {
    expect(PUFF_THIN).toBeGreaterThanOrEqual(0.5);
    expect(PUFF_THIN).toBeLessThanOrEqual(0.75);
    for (const u of [0.2, 0.5, 0.8]) {
      expect(puffRadius(u, 0)).toBe(plumeRadius(u));
      expect(puffRadius(u, 1)).toBeCloseTo(plumeRadius(u) * PUFF_THIN, 10);
      expect(puffRadius(u, 2)).toBe(plumeRadius(u));
    }
    // o gomo fino ainda encosta nos vizinhos no meio da pluma: estrangula, não corta
    const gap = (a: number, b: number): number => Math.hypot(plumeRise(b) - plumeRise(a), plumeDrift(b) - plumeDrift(a));
    expect(gap(0.5, 0.5 + 1 / PUFFS)).toBeLessThan(puffRadius(0.5, 0) + puffRadius(0.5 + 1 / PUFFS, 1));
  });

  it("fumaça e lona não recebem luz: a lona é papel de dia e escurece de noite; a fumaça é tinta de dia e meio-tom de noite; o sulco do menir só acende de noite", () => {
    const smoke = signs.group.getObjectByName("signs:smoke") as THREE.InstancedMesh;
    const pale = signs.group.getObjectByName("signs:pale") as THREE.Mesh;
    const sm = smoke.material as THREE.MeshBasicMaterial;
    const pm = pale.material as THREE.MeshBasicMaterial;
    expect(sm.type).toBe("MeshBasicMaterial");
    expect(pm.type).toBe("MeshBasicMaterial");
    const EXPOSURE = 1.8;
    signs.update(0, here, 1, []);
    const dayPale = pm.color.r;
    expect(dayPale * 0.9 * EXPOSURE).toBeGreaterThan(TONE_DAY.hi);
    signs.update(0, here, 0, []);
    expect(pm.color.r).toBeLessThan(dayPale * 0.5);
    signs.update(0, here, 1, []);
    // a fumaça: tinta de dia (abaixo do corte escuro da curva do dia), meio-tom de noite
    expect(SMOKE_DAY * EXPOSURE).toBeLessThan(TONE_DAY.lo);
    expect(SMOKE_NIGHT * EXPOSURE).toBeGreaterThan(TONE_NIGHT.lo + 0.1);
    expect(SMOKE_NIGHT * EXPOSURE).toBeLessThan(TONE_NIGHT.hi - 0.05);
    expect(sm.color.r).toBeCloseTo(SMOKE_DAY, 6);
    signs.update(0, here, 0, []);
    expect(sm.color.r).toBeCloseTo(SMOKE_NIGHT, 6);
    // o sulco do menir: acento só de noite
    const groove = (signs.group.getObjectByName("signs:accent") as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(groove.color.r).toBeGreaterThan(0.5);
    signs.update(0, here, 1, []);
    expect(groove.color.r).toBeLessThan(0.1);
  });

  it("cada marco de beira de vale ganha uma vara com duas fitas, uma clara e uma escura (pano sem luz, 8 triângulos)", () => {
    const bare = new FindSigns(finds(), allSites());
    const withMarks = new FindSigns(finds(), allSites(), WAYMARKS);
    const tris = (f: FindSigns): number => (f.group.getObjectByName("signs:pale") as THREE.Mesh).geometry.getAttribute("position").count / 3;
    expect(tris(withMarks) - tris(bare)).toBe(WAYMARKS.length * 8);
    expect(RIBBON_W).toBeGreaterThanOrEqual(1.6); // a 60 m a coluna tem ~1 m: fita mais estreita some
  });

  it("cada miúdo levanta um sinal do tipo dele até a altura prometida em MINOR_SIGN, e o brilho se vê do alcance todo", () => {
    const all = minors().map((m) => ({ id: m.id, kind: m.kind, x: m.x, z: m.z, top: MINOR_PIECE[m.kind].h }));
    const s2 = new FindSigns([], [], [], all);
    expect(s2.minorInfo).toHaveLength(all.length);
    const kinds = new Set<string>();
    for (const i of s2.minorInfo) {
      kinds.add(i.kind);
      expect(i.top, `${i.kind} ${i.id}`).toBeGreaterThanOrEqual(MINOR_SIGN[i.kind].top * 0.85);
      expect(i.top, `${i.kind} ${i.id}`).toBeLessThanOrEqual(MINOR_SIGN[i.kind].top + 1.6); // a estaca fica ao lado: em encosta o pé dela sobe
    }
    expect(kinds.size).toBe(10); // aljava, erva, alforje, pedra, toca, laço, marca, jirau, árvore oca e ossada
    // pego, o sinal alto some (sinal de pé em lugar vazio é pista que mente); os outros ficam
    const [first, second] = all;
    // jirau, árvore oca e ossada SÃO a coisa: pegos, o sinal fica (nenhum aviso some, a coisa continua lá)
    const perm = all.filter((m) => m.kind === "jirau" || m.kind === "colmeia" || m.kind === "ossada");
    expect(perm).toHaveLength(70); // 18 da rodada 14 + 34 da rodada 15 + 18 da rodada 16 (conteúdo novo)
    expect(s2.minorSignTris(first.id)).toBeGreaterThan(0);
    const rev = s2.revision;
    s2.update(0, { x: 0, y: 2, z: 0 }, 1, [], [first.id]);
    expect(s2.minorSignTris(first.id)).toBe(0);
    // a revisão sobe (é ela que manda refazer o mapa de sombra: a sombra do poste não fica no chão) e só uma vez
    expect(s2.revision).toBe(rev + 1);
    s2.update(1, { x: 0, y: 2, z: 0 }, 1, [], [first.id]);
    expect(s2.revision).toBe(rev + 1);
    expect(s2.minorSignTris(second.id)).toBeGreaterThan(0);
    const before = perm.map((m) => s2.minorSignTris(m.id));
    s2.update(2, { x: 0, y: 2, z: 0 }, 1, [], perm.map((m) => m.id));
    expect(perm.map((m) => s2.minorSignTris(m.id))).toEqual(before);
    expect(before.every((n) => n > 0)).toBe(true);
    for (const name of ["signs:minors", "signs:minorsPale"]) {
      const pos = (s2.group.getObjectByName(name) as THREE.Mesh).geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getY(i))).toBe(true);
    }
    // o fuso do brilho, no fim do alcance, tem pelo menos 2 linhas de texto de altura (linha ≈ 0,032 × distância)
    expect(2 * SPARK_TALL.k * SPARK_RANGE).toBeGreaterThanOrEqual(2 * 0.032 * SPARK_RANGE);
    for (const k of Object.keys(MINOR_SIGN) as (keyof typeof MINOR_SIGN)[]) expect(MINOR_SIGN[k].range, k).toBeLessThanOrEqual(SPARK_RANGE + 4);
  });

  it("miúdo e marco brilham de perto enquanto não foram pegos ou lidos, e apagam depois", () => {
    const m = { id: 7, kind: "aljava" as const, x: 30, z: 30, top: 1 };
    const s2 = new FindSigns([], [], [{ x: 60, z: 60 }], [m]);
    const beads = s2.group.getObjectByName("signs:glints") as THREE.InstancedMesh;
    s2.update(0, { x: 31, y: 2, z: 30 }, 1, []);
    expect(beads.count).toBe(1);
    s2.update(0, { x: 31, y: 2, z: 30 }, 1, [], [7]);
    expect(beads.count).toBe(0);
    s2.update(0, { x: 61, y: 2, z: 60 }, 1, [], [], []);
    expect(beads.count).toBe(1);
    s2.update(0, { x: 61, y: 2, z: 60 }, 1, [], [], [0]);
    expect(beads.count).toBe(0);
    // id igual em conjuntos diferentes não se confunde: achado 7 aberto não apaga o miúdo 7
    s2.update(0, { x: 31, y: 2, z: 30 }, 1, [7]);
    expect(beads.count).toBe(1);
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
    expect(smoke.count).toBe(signs.info.filter((i) => i.smoke).length * PUFFS);
  });

  it("o brilho do baú é de papel (não de acento), só acende de perto e some quando o achado já foi aberto; a lanterna só cresce de noite", () => {
    const beads = signs.group.getObjectByName("signs:beads") as THREE.InstancedMesh;
    const glints = signs.group.getObjectByName("signs:glints") as THREE.InstancedMesh;
    const lanterns = signs.info.filter((i) => i.kind === "mirante").length;
    const f = finds().find((x) => x.kind === "carroca");
    if (!f) throw new Error("sem carroça");
    const near = { x: f.loot.x + SPARK_RANGE - 3, y: 2, z: f.loot.z };
    signs.update(0, near, 1, []);
    expect(beads.count).toBe(lanterns);
    expect(glints.count).toBe(1);
    // papel: branco puro, sem saturação (o filtro só lê como acento o que é saturado)
    const c = (glints.material as THREE.MeshBasicMaterial).color;
    expect(Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)).toBeLessThan(0.05);
    // metade papel, metade tinta (cinza, nunca acento): uma das duas contrasta com qualquer fundo
    const g = glintGeometry();
    const pos = g.getAttribute("position");
    const col = g.getAttribute("color");
    let up = 0;
    let down = 0;
    for (let i = 0; i < pos.count; i += 3) {
      const top = pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2) > 0;
      for (let k = 0; k < 3; k++) {
        expect(col.getX(i + k)).toBe(col.getY(i + k));
        expect(col.getY(i + k)).toBe(col.getZ(i + k));
        if (top) expect(col.getX(i + k)).toBeGreaterThan(0.9);
        else expect(col.getX(i + k)).toBeLessThan(0.1);
      }
      if (top) up++;
      else down++;
    }
    expect(up).toBe(4);
    expect(down).toBe(4);
    expect((glints.material as THREE.MeshBasicMaterial).vertexColors).toBe(true);
    // as metades trocam a cada SPARK_BLINK, e dois brilhos vizinhos não piscam juntos
    expect(sparkFlipped(0, 0)).toBe(false);
    expect(sparkFlipped(SPARK_BLINK * 1.01, 0)).toBe(true);
    expect(sparkFlipped(SPARK_BLINK * 2.01, 0)).toBe(false);
    expect(new Set([0, 1, 2, 3, 4, 5].map((id) => sparkFlipped(0, id))).size).toBe(2);
    expect(SPARK_BLINK).toBeGreaterThanOrEqual(0.4); // mais rápido que isso é estrobo
    signs.update(0, near, 1, [f.id]);
    expect(glints.count).toBe(0);
    signs.update(0, { x: f.loot.x + SPARK_RANGE + 4, y: 2, z: f.loot.z }, 1, []);
    expect(glints.count).toBe(0);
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

describe("silhueta dos miúdos de mata e de caça (rodada 14: laço, marca, jirau, colmeia e ossada não se liam)", () => {
  /** Vértices do sinal de UM miúdo isolado em (30, 30), em metros relativos ao pé: x, z do chão e y acima dele. */
  const verts = (kind: "laco" | "marca" | "jirau" | "colmeia" | "ossada" | "alforje"): { dx: number; dz: number; h: number; tone: number }[] => {
    const s = new FindSigns([], [], [], [{ id: 1, kind, x: 30, z: 30, top: 1 }]);
    const g = groundAt(30, 30);
    const out: { dx: number; dz: number; h: number; tone: number }[] = [];
    for (const name of ["signs:minors", "signs:minorsPale"]) {
      const mesh = s.group.getObjectByName(name) as THREE.Mesh | undefined;
      if (!mesh) continue;
      const pos = mesh.geometry.getAttribute("position");
      const col = mesh.geometry.getAttribute("color");
      for (let i = 0; i < pos.count; i++) out.push({ dx: pos.getX(i) - 30, dz: pos.getZ(i) - 30, h: pos.getY(i) - g, tone: col.getX(i) });
    }
    // as duas malhas (madeira e pano) têm pilhas de transformação próprias: pano fora do `local` caía na origem do mundo
    for (const p of out) expect(Math.hypot(p.dx, p.dz), `${kind}: vértice longe do pé`).toBeLessThanOrEqual(6);
    return out;
  };
  const span = (v: { dx: number; dz: number }[]): number => {
    let w = 0;
    for (const a of v) for (const b of v) w = Math.max(w, Math.hypot(a.dx - b.dx, a.dz - b.dz));
    return w;
  };

  it("laço: a vara arqueia por cima (≥ 2,3 m) e a argola de ~1,6 m pende da ponta, com vão sob ela (sem pé no chão)", () => {
    const v = verts("laco");
    expect(Math.max(...v.map((p) => p.h))).toBeGreaterThanOrEqual(2.3);
    expect(span(v)).toBeGreaterThanOrEqual(3.5);
    // a argola: vértices entre 0,35 e 1,0 m acima do chão e afastados do pé da vara, e nada dela toca o chão
    const ring = v.filter((p) => p.h > 0.35 && p.h < 1.0 && Math.hypot(p.dx, p.dz) < 4.5);
    expect(ring.length).toBeGreaterThan(20);
  });

  /** x e z locais (a peça gira com `broadside`) dos vértices de `verts`. */
  const local = (p: { dx: number; dz: number }): { u: number; w: number } => {
    const g = broadside(30, 30);
    return { u: p.dx * Math.cos(g) - p.dz * Math.sin(g), w: p.dx * Math.sin(g) + p.dz * Math.cos(g) };
  };
  /** Triângulos de um miúdo isolado, nas duas malhas. */
  const trisOf = (kind: "marca" | "ossada" | "alforje"): number => {
    const s = new FindSigns([], [], [], [{ id: 1, kind, x: 30, z: 30, top: 1 }]);
    let n = 0;
    for (const name of ["signs:minors", "signs:minorsPale"]) {
      const mesh = s.group.getObjectByName(name) as THREE.Mesh | undefined;
      if (mesh) n += mesh.geometry.getAttribute("position").count / 3;
    }
    return n;
  };

  // Rodada 17: a marca lia "portão" (74): poste, travessa de 4,2 m e tiras penduradas dela. Agora é UM poste torto com três tiras de um lado só.
  it("marca (rodada 17): um poste só, torto, sem travessa, e três tiras penduradas de um lado só em alturas diferentes", () => {
    const v = verts("marca");
    const ink = v.filter((p) => p.tone > 0.05 && p.tone < 0.5); // o poste é a única madeira (o pano usa 0,03 e 0,9)
    expect(ink.length, "o poste").toBeGreaterThan(0);
    // nada de travessa: a madeira inteira cabe numa faixa estreita em planta (poste de 0,4 m que tomba uns 0,4 m)
    expect(span(ink), "a madeira é um poste só").toBeLessThanOrEqual(0.4 + 0.75 + 0.35);
    for (const [lo, hi] of [[3, 3.8], [1.5, 3], [0, 1.5]] as const) expect(span(ink.filter((p) => p.h > lo && p.h <= hi)), `faixa ${lo}-${hi} m`).toBeLessThanOrEqual(0.9);
    // torto: o pé e o topo não ficam no mesmo prumo
    const lean = (lo: number, hi: number): number => {
      const q = ink.filter((p) => p.h > lo && p.h < hi).map((p) => local(p).u);
      return (Math.max(...q) + Math.min(...q)) / 2;
    };
    // o joelho (a 1,5 m) sai do prumo que ligaria o pé ao topo (de 0 a 3,7 m)
    const foot = lean(-0.5, 0.2);
    const topX = lean(3.2, 3.8);
    expect(Math.abs(lean(1.3, 1.7) - (foot + ((topX - foot) * 1.8) / 4)), "o poste é torto").toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...ink.map((p) => p.h))).toBeGreaterThanOrEqual(3.5);
    // as tiras: todas do mesmo lado do poste (u local ≥ -0,3: não passam do eixo do poste), três alturas de amarração, cada uma com 1,5 m ou mais de comprimento
    const strips = v.filter((p) => p.tone <= 0.05 || p.tone >= 0.85);
    for (const p of strips) expect(local(p).u, "tira do outro lado do poste").toBeGreaterThanOrEqual(-0.3);
    const tops = new Set(strips.filter((p) => p.h > 2.4).map((p) => Math.round(p.h * 20) / 20));
    for (const y of [3.45, 3.0, 2.5]) expect(tops.has(y), `tira amarrada a ${y} m`).toBe(true);
    expect(Math.min(...strips.map((p) => p.h)), "as tiras são compridas: a maior pende ~2 m").toBeLessThanOrEqual(1.6);
    expect(span(strips), "as tiras abrem em leque").toBeGreaterThanOrEqual(1.5);
    // alternam claro e escuro: contra mata ou contra papel, pelo menos duas se leem
    expect(strips.some((p) => p.tone >= 0.85) && strips.some((p) => p.tone <= 0.05)).toBe(true);
  });

  // Rodada 16: o jirau lia "quiosque" (piso grosso a 2,7 m, perna grossa) e virou plataforma alta e aberta: piso fino a 3,5 m, estacas
  // esguias e a escada comprida. A forma mudou; a regra do vão embaixo ficou.
  it("jirau (rodada 16): piso FINO (≤ 0,3 m) a ~3,5 m sobre quatro estacas afastadas, vão de papel embaixo, sem telhado e a escada passando do piso", () => {
    const v = verts("jirau");
    const floor = v.filter((p) => p.tone > 0.8); // o piso é o único papel do jirau
    expect(floor.length).toBeGreaterThan(0);
    expect(span(floor)).toBeGreaterThanOrEqual(3);
    const fh = floor.map((p) => p.h);
    expect(Math.max(...fh) - Math.min(...fh), "piso fino").toBeLessThanOrEqual(0.3);
    expect(Math.min(...fh), "piso alto").toBeGreaterThanOrEqual(3.2);
    // sob o piso, no miolo (a menos de 1 m do centro), não há nada entre 0,3 e 3 m
    expect(v.filter((p) => p.h > 0.3 && p.h < 3 && Math.hypot(p.dx, p.dz) < 1)).toHaveLength(0);
    // a escada passa 1 m do piso e é a única coisa que passa; sem telhado (nada acima de 4,6 m)
    expect(Math.max(...v.map((p) => p.h))).toBeGreaterThanOrEqual(4.3);
    expect(Math.max(...v.map((p) => p.h))).toBeLessThanOrEqual(4.8);
  });

  // Rodada 16: o alforje era um saquinho de 0,6 × 1,2 m numa estaca fina ("ninguém acha a 8 m"). Agora são dois sacos de papel com a aba em tinta
  // e a fivela em papel, pendurados à altura dos olhos.
  it("alforje (rodada 16): dois sacos de papel de ~0,6 × 0,8 m lado a lado, com a aba em tinta por cima e a fivela em papel, a 1,3 a 2,2 m do chão", () => {
    const v = verts("alforje");
    const bags = v.filter((p) => p.tone > 0.8 && p.h > 1.3 && p.h < 2.2);
    expect(bags.length).toBeGreaterThan(30);
    expect(span(bags), "os dois sacos juntos").toBeGreaterThanOrEqual(1.7);
    const hs = bags.map((p) => p.h);
    expect(Math.max(...hs) - Math.min(...hs), "altura do conjunto").toBeGreaterThanOrEqual(0.75);
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThanOrEqual(1.2);
    // a aba em tinta (0,03) sobre o saco e a fivela em papel NA aba (mais alta que o topo do saco)
    const flap = v.filter((p) => p.tone < 0.1 && p.h > 1.7 && p.h < 2.3 && Math.hypot(p.dx, p.dz) < 1.2);
    expect(flap.length).toBeGreaterThan(30);
    const buckle = v.filter((p) => p.tone > 0.8 && p.h > 1.9 && Math.abs(p.dx) + Math.abs(p.dz) > 0);
    expect(buckle.length).toBeGreaterThan(0);
    // o poste e a travessa passam dos sacos
    expect(Math.max(...v.map((p) => p.h))).toBeGreaterThanOrEqual(2.9);
  });

  it("colmeia: o cesto é mais largo que alto (≤ 1,3 m de altura) e o resto é só um tronco morto fino ao lado", () => {
    const v = verts("colmeia");
    const hive = v.filter((p) => p.h > 0.75 && p.h < 2.2 && Math.hypot(p.dx, p.dz) < 1.1);
    expect(hive.length).toBeGreaterThan(40);
    const wide = span(hive);
    const tall = Math.max(...hive.map((p) => p.h)) - Math.min(...hive.map((p) => p.h));
    expect(wide).toBeGreaterThan(tall);
    expect(tall).toBeLessThanOrEqual(1.4);
    // nada de monólito: acima de 2,3 m só o tronco fino, de 0,6 m de largura no máximo
    expect(span(v.filter((p) => p.h > 2.3 && p.h < 3.3))).toBeLessThanOrEqual(1.2);
  });

  // Rodada 17: o crânio é massa clara com a órbita escura (borda de tinta) e a galhada são duas pás separadas por vão de céu (90).
  it("ossada (rodada 17): crânio claro com órbita escura de ~0,4 m e duas pás de galhada com vão de 0,6 m ou mais entre elas", () => {
    const v = verts("ossada").map((p) => ({ ...p, ...local(p) }));
    // o crânio: papel entre 0,1 e 0,9 m do chão e à frente das costelas (u < -0,7), de lado (|w| > 0,3)
    const skull = v.filter((p) => p.tone >= 0.85 && p.h > 0.05 && p.h < 0.95 && p.u < -0.7 && Math.abs(p.w) > 0.2);
    expect(skull.length, "papel do crânio").toBeGreaterThan(8);
    expect(Math.max(...skull.map((p) => p.u)) - Math.min(...skull.map((p) => p.u)), "o crânio de lado: cabeça e focinho").toBeGreaterThanOrEqual(1.8);
    const orbit = v.filter((p) => p.tone <= 0.05 && p.h > 0.4 && p.h < 0.95 && p.u > -2 && p.u < -0.7 && Math.abs(p.w) > 0.395);
    expect(orbit.length, "a órbita nas duas faces").toBeGreaterThanOrEqual(8);
    expect(Math.max(...orbit.map((p) => p.h)) - Math.min(...orbit.map((p) => p.h)), "órbita alta").toBeGreaterThanOrEqual(0.35);
    // as pás: papel entre 1,8 e 2,7 m, uma de cada lado do crânio, com vão de céu entre elas
    const palms = v.filter((p) => p.tone >= 0.85 && p.h > 1.8 && p.h < 2.7).map((p) => p.u);
    const left = palms.filter((u) => u < SKULL.x);
    const right = palms.filter((u) => u >= SKULL.x);
    expect(left.length, "pá de um lado").toBeGreaterThan(0);
    expect(right.length, "pá do outro").toBeGreaterThan(0);
    expect(Math.min(...right) - Math.max(...left), "vão de céu entre as pás").toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...left) - Math.min(...left), "largura do miolo da pá").toBeGreaterThanOrEqual(0.7);
    expect(Math.max(...right) - Math.min(...right), "largura do miolo da pá").toBeGreaterThanOrEqual(0.7);
  });

  it("marca, ossada e alforje não gastam mais triângulos que na rodada 16 (52, 296 e 112)", () => {
    expect(trisOf("marca")).toBeLessThanOrEqual(52);
    expect(trisOf("ossada")).toBeLessThanOrEqual(296);
    expect(trisOf("alforje")).toBeLessThanOrEqual(112);
  });

  // Rodada 16: de seis costelas a 0,62 m com o arco entortado (um borrão de viés) pra cinco a 0,8 m, retas, com vão de 0,58 m.
  it("ossada (rodada 16): cinco costelas grossas em fila com vão de 0,45 m ou mais entre elas, e a galhada em duas pás largas (4 m ou mais) acima", () => {
    const v = verts("ossada");
    expect(span(v.filter((p) => p.h > 1.5))).toBeGreaterThanOrEqual(3);
    expect(span(v)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...v.map((p) => p.h))).toBeGreaterThanOrEqual(2.5);
    // as costelas: a 0,9 m do chão, na parte da espinha (x local de 0 pra frente), os vértices se juntam em cinco grupos em x local
    const rot = broadside(30, 30);
    const us = v
      .filter((p) => p.h > 0.7 && p.h < 1.1)
      .map((p) => p.dx * Math.cos(rot) - p.dz * Math.sin(rot))
      .filter((u) => u > -0.6 && u < 3.6)
      .sort((a, b) => a - b);
    const groups: [number, number][] = [];
    for (const u of us) {
      const last = groups[groups.length - 1];
      if (last && u - last[1] < 0.3) last[1] = u;
      else groups.push([u, u]);
    }
    expect(groups, "cinco costelas").toHaveLength(5);
    for (let k = 1; k < groups.length; k++) expect(groups[k][0] - groups[k - 1][1], `vão entre as costelas ${k - 1} e ${k}`).toBeGreaterThanOrEqual(0.45);
  });
});
