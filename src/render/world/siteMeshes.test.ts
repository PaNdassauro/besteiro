import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { minors } from "../../lib/world/minor";
import { allSites, WAYMARKS } from "../../lib/world/sites";
import { CUT_GEO_MATERIAL } from "../obra";
import { buildSites, CUT_PREFIX, farGlowMaterial, GLOW_FAR, glowReach, setGlowDay } from "./siteMeshes";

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

describe("alcance da brasa do mundo (GLOW_FAR): de dia ponto com dono, de noite chamariz", () => {
  it("de dia a brasa de peça só se desenha de perto e a da torre de mais longe; de noite as duas alcançam longe", () => {
    expect(glowReach("piece", 1)).toBe(GLOW_FAR.piece.day);
    expect(glowReach("piece", 0)).toBe(GLOW_FAR.piece.night);
    expect(GLOW_FAR.piece.day).toBeLessThanOrEqual(66); // a fogueira a 66 m, de dia, era vermelho sem dono (print 33)
    expect(GLOW_FAR.tower.day).toBeGreaterThan(GLOW_FAR.piece.day);
    expect(GLOW_FAR.piece.night).toBeGreaterThan(GLOW_FAR.tower.day);
    expect(GLOW_FAR.tower.night).toBeGreaterThan(GLOW_FAR.piece.night);
    // olho de bicho: de dia some antes de 49 m (os olhos a 49–160 m eram o vermelho sem dono dos prints 85, 96 e 15)
    expect(GLOW_FAR.eye.day).toBeLessThan(49);
    expect(GLOW_FAR.eye.night).toBeGreaterThan(GLOW_FAR.eye.day * 2);
    expect(glowReach("eye", 1)).toBe(GLOW_FAR.eye.day);
  });
  it("anda de um ao outro sem saltar e não sai da faixa com o tanto de dia fora de 0..1", () => {
    let prev = glowReach("piece", 0);
    for (let k = 1; k <= 20; k++) {
      const v = glowReach("piece", k / 20);
      expect(v).toBeLessThan(prev);
      prev = v;
    }
    expect(glowReach("tower", -3)).toBe(GLOW_FAR.tower.night);
    expect(glowReach("tower", 7)).toBe(GLOW_FAR.tower.day);
  });
  it("o material descarta por profundidade com o uniform do seu tipo", () => {
    const m = farGlowMaterial("piece");
    const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: "void main() {\n#include <project_vertex>\n}", fragmentShader: "void main() {\n}" };
    m.onBeforeCompile(shader as unknown as Parameters<typeof m.onBeforeCompile>[0], undefined as unknown as Parameters<typeof m.onBeforeCompile>[1]);
    expect(shader.fragmentShader).toContain("uniform float glowFar;");
    // corta pela distância até o olho (varying), não pela profundidade: o alcance é o mesmo no centro e no canto da tela
    expect(shader.vertexShader).toContain("vGlowDist = length(mvPosition.xyz);");
    expect(shader.fragmentShader).toContain("if (vGlowDist > glowFar) discard;");
    expect(shader.fragmentShader).not.toContain("gl_FragCoord.w");
    setGlowDay(1);
    expect(shader.uniforms.glowFar.value).toBe(GLOW_FAR.piece.day);
    setGlowDay(0);
    expect(shader.uniforms.glowFar.value).toBe(GLOW_FAR.piece.night);
    setGlowDay(1);
  });
});
