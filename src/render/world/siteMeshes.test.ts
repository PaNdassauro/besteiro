import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { minors } from "../../lib/world/minor";
import { allSites, WAYMARKS } from "../../lib/world/sites";
import { CUT_GEO_MATERIAL } from "../obra";
import { buildSites, CUT_PREFIX } from "./siteMeshes";

describe("miúdos e marcos recortados do chão", () => {
  const sites = allSites();
  const cut = sites.filter((s) => s.cut);

  it("todo miúdo e todo marco tem peça recortada; casa, muro e forte não", () => {
    for (const m of minors()) expect(cut.some((s) => s.x === m.x && s.z === m.z)).toBe(true);
    for (const w of WAYMARKS) expect(cut.some((s) => Math.hypot(s.x - w.x, s.z - w.z) < 0.01)).toBe(true);
    expect(cut.every((s) => s.place === null && s.find === undefined)).toBe(true);
    // era "menos da metade das peças é recortada", que só valia enquanto os miúdos eram poucos (com os 50 da rodada
    // 15 a razão foi a 0,52). O que a linha guardava é que construção não vira recorte: toda peça recortada fica a
    // menos de 6 m de um miúdo ou marco, e as construções (não recortadas) seguem lá, mais de 200
    const anchors = [...minors().map((m) => ({ x: m.x, z: m.z })), ...WAYMARKS.map((w) => ({ x: w.x, z: w.z }))];
    for (const s of cut) expect(anchors.some((a) => Math.hypot(a.x - s.x, a.z - s.z) < 6), `${s.x},${s.z}`).toBe(true);
    expect(sites.length - cut.length).toBeGreaterThan(200);
  });

  it("as malhas recortadas levam a classe de figura no passe de geometria, e só elas", () => {
    const group = buildSites(sites);
    const meshes = group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    const marked = meshes.filter((m) => m.userData.geoMaterial === CUT_GEO_MATERIAL);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((m) => m.name.startsWith(`sites:${CUT_PREFIX}`))).toBe(true);
    expect(meshes.filter((m) => m.name.startsWith(`sites:${CUT_PREFIX}`)).length).toBe(marked.length);
  });
});
