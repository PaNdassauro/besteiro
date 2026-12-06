import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { minors } from "../../lib/world/minor";
import { allSites, WAYMARKS } from "../../lib/world/sites";
import { FIGURE_GEO_MATERIAL } from "../obra";
import { buildSites, CUT_PREFIX } from "./siteMeshes";

describe("miúdos e marcos recortados do chão", () => {
  const sites = allSites();
  const cut = sites.filter((s) => s.cut);

  it("todo miúdo e todo marco tem peça recortada; casa, muro e forte não", () => {
    for (const m of minors()) expect(cut.some((s) => s.x === m.x && s.z === m.z)).toBe(true);
    for (const w of WAYMARKS) expect(cut.some((s) => Math.hypot(s.x - w.x, s.z - w.z) < 0.01)).toBe(true);
    expect(cut.every((s) => s.place === null && s.find === undefined)).toBe(true);
    expect(cut.length).toBeLessThan(sites.length / 2);
  });

  it("as malhas recortadas levam a classe de figura no passe de geometria, e só elas", () => {
    const group = buildSites(sites);
    const meshes = group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    const marked = meshes.filter((m) => m.userData.geoMaterial === FIGURE_GEO_MATERIAL);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((m) => m.name.startsWith(`sites:${CUT_PREFIX}`))).toBe(true);
    expect(meshes.filter((m) => m.name.startsWith(`sites:${CUT_PREFIX}`)).length).toBe(marked.length);
  });
});
