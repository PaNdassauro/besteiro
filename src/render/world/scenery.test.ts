import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { groundAt } from "../../lib/world/field";
import { SCENERY, SCENERY_KIND, sceneryRange } from "../../lib/world/scenery";
import { GALLOWS, SceneryMeshes, WINDMILL } from "./scenery";

describe("cenário alto: a malha cumpre o que os dados declaram", () => {
  const m = new SceneryMeshes();
  const mesh = m.group.getObjectByName("scenery:solid") as THREE.Mesh;
  const pos = mesh.geometry.getAttribute("position");

  /** Vértices da peça: tudo a até 7 m dela (as peças ficam a centenas de metros umas das outras). */
  const verts = (x: number, z: number): { x: number; y: number; z: number }[] => {
    const out: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.hypot(pos.getX(i) - x, pos.getZ(i) - z) <= 7) out.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    return out;
  };

  it("são seis, duas de cada tipo, com nome próprio", () => {
    expect(m.info).toHaveLength(6);
    for (const k of ["moinho", "forca", "cruzeiro"] as const) expect(SCENERY.filter((s) => s.kind === k), k).toHaveLength(2);
    expect(new Set(SCENERY.map((s) => s.name)).size).toBe(6);
  });

  it("o topo da malha passa do topo declarado (e dos 6 m pedidos) sem ir muito além", () => {
    for (const s of SCENERY) {
      const v = verts(s.x, s.z);
      expect(v.length, s.name).toBeGreaterThan(0);
      const top = Math.max(...v.map((p) => p.y)) - groundAt(s.x, s.z);
      expect(top, s.name).toBeGreaterThanOrEqual(SCENERY_KIND[s.kind].top - 0.15);
      expect(top, s.name).toBeLessThanOrEqual(SCENERY_KIND[s.kind].top + 0.6);
      expect(SCENERY_KIND[s.kind].top).toBeGreaterThanOrEqual(6);
    }
  });

  it("o ponto mais largo da silhueta tem a largura declarada (que dá o alcance): ≥ 2,2 m", () => {
    for (const s of SCENERY) {
      const v = verts(s.x, s.z);
      let widest = 0;
      for (let a = 0; a < Math.PI; a += Math.PI / 36) {
        const c = Math.cos(a);
        const n = Math.sin(a);
        const t = v.map((p) => p.x * c + p.z * n);
        widest = Math.max(widest, Math.max(...t) - Math.min(...t));
      }
      expect(widest, s.name).toBeGreaterThanOrEqual(SCENERY_KIND[s.kind].width - 0.05);
      expect(SCENERY_KIND[s.kind].width).toBeGreaterThanOrEqual(2.2);
      expect(sceneryRange(widest), s.name).toBeGreaterThanOrEqual(sceneryRange(SCENERY_KIND[s.kind].width));
    }
  });

  const widestOf = (v: { x: number; z: number }[]): number => {
    let w = 0;
    for (let a = 0; a < Math.PI; a += Math.PI / 36) {
      const t = v.map((p) => p.x * Math.cos(a) + p.z * Math.sin(a));
      w = Math.max(w, Math.max(...t) - Math.min(...t));
    }
    return w;
  };

  // Rodada 16: o moinho lia "torre com bico" (as pás de 1,8 × 6,5 m com uma quebrada pela metade, a 60 m um cisco): agora quatro chapas inteiras de
  // 8,4 × 2 m, com giro de 35°, numa torre tronco-cônica mais larga na base (4,2 m) que no topo (1,6 m), cubo a 8 m.
  it("moinho (rodada 16): quatro pás inteiras em X (cada uma com 7 m ou mais de comprimento e 1,4 m ou mais de largura, o X de frente passa de 11 m) sobre uma torre mais larga na base", () => {
    expect(WINDMILL.sail).toBeGreaterThanOrEqual(7);
    expect(WINDMILL.sailWidth).toBeGreaterThanOrEqual(1.4);
    expect(WINDMILL.base).toBeGreaterThan(WINDMILL.top * 2); // tronco-cônica: a base é bem mais larga que o topo
    for (const s of SCENERY.filter((q) => q.kind === "moinho")) {
      const g = groundAt(s.x, s.z);
      const v = verts(s.x, s.z);
      // coordenadas locais: u à direita da peça (x local), w pra frente (z local)
      const loc = v.map((p) => ({
        u: (p.x - s.x) * Math.cos(s.yaw) - (p.z - s.z) * Math.sin(s.yaw),
        w: (p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw),
        h: p.y - g,
      }));
      expect(widestOf(v.filter((p) => p.y > g + WINDMILL.hub + 1.5)), `${s.name}: X acima do telhado`).toBeGreaterThanOrEqual(8);
      expect(widestOf(v), `${s.name}: o X inteiro`).toBeGreaterThanOrEqual(11);
      const base = v.filter((p) => p.y < g - 0.3);
      expect(widestOf(base), `${s.name}: base da torre`).toBeGreaterThanOrEqual(4);
      expect(widestOf(base), `${s.name}: base esguia`).toBeLessThanOrEqual(6.5);
      // as quatro pás: em cada quadrante do plano das pás (u, h em relação ao cubo) há chapa cheia que vai a 5 m ou mais do cubo na diagonal
      for (const [su, sh] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        const q = loc.filter((p) => su * p.u > 0.5 && sh * (p.h - WINDMILL.hub) > 0.5 && p.w > 1.2);
        expect(q.length, `${s.name}: pá ${su},${sh}`).toBeGreaterThan(6);
        const reach = Math.max(...q.map((p) => Math.hypot(p.u, p.h - WINDMILL.hub)));
        expect(reach, `${s.name}: a pá ${su},${sh} vai longe do cubo`).toBeGreaterThanOrEqual(WINDMILL.sail - 0.6);
      }
      // a torre afina: o topo do tronco (a `height` - 0,5 m do chão) é bem mais estreito que a base
      const topW = widestOf(v.filter((p, i) => Math.abs(p.y - g - (WINDMILL.height - 0.5)) < 0.05 && Math.abs(loc[i].w) < 1.2));
      expect(topW, `${s.name}: topo da torre`).toBeLessThanOrEqual(2 * WINDMILL.top + 0.1);
      expect(widestOf(base) - topW, `${s.name}: torre afina`).toBeGreaterThan(2);
      // as pás descem abaixo do cubo (as duas de baixo existem) e sobem acima dele
      const hub = g + WINDMILL.hub;
      expect(Math.min(...v.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) > 3.2).map((p) => p.y)), s.name).toBeLessThan(hub - 4);
      expect(Math.max(...v.map((p) => p.y)), s.name).toBeGreaterThan(hub + 5);
    }
  });

  // Rodada 16: o corpo pendurado era um bloco de 1,2 × 3,2 m (a Marina leu "batente de porta com algo dentro"): agora cabeça, pescoço fino, ombros
  // de 1,5 m, tronco que afina, pernas juntas e pés, 4,1 m de altura, pendendo de uma corda de 1,3 m. A forma mudou; Γ, escora e vão de céu ficam.
  it("forca de gibão: um Γ limpo (poste ≥ 1 m, braço ≥ 0,9 m com 3,5 m ou mais, uma escora em diagonal) e UM corpo (cabeça, ombros, pernas que afinam) pendurado numa corda, 1,2 m ou mais longe do poste", () => {
    // poste e braço mais grossos que antes (0,8 e 0,7): a 32 m, com uma linha ≈ 1 m, o braço de 0,7 era meia linha e o poste duas colunas ocas
    expect(GALLOWS.post).toBeGreaterThanOrEqual(1);
    expect(GALLOWS.arm).toBeGreaterThanOrEqual(0.9);
    expect(GALLOWS.reach - GALLOWS.post / 2).toBeGreaterThanOrEqual(3.5);
    expect(GALLOWS.height).toBeLessThanOrEqual(8.05);
    expect(GALLOWS.cageH).toBeGreaterThanOrEqual(2.5 * GALLOWS.cageW); // o corpo é mais alto que largo: não é "uma caixinha"
    expect(GALLOWS.rope).toBeGreaterThanOrEqual(0.3); // a corda é visível
    for (const s of SCENERY.filter((q) => q.kind === "forca")) {
      const g = groundAt(s.x, s.z);
      // coordenadas locais da peça: u ao longo do braço (x local), w pra frente (z local)
      const loc = verts(s.x, s.z).map((p) => ({
        u: (p.x - s.x) * Math.cos(s.yaw) - (p.z - s.z) * Math.sin(s.yaw),
        w: (p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw),
        h: p.y - g,
      }));
      const at = s.name;
      // o poste: grosso, de ponta a ponta do chão ao topo (8 m), e é o ponto mais alto
      expect(Math.max(...loc.map((p) => p.h)), at).toBeGreaterThanOrEqual(7.95);
      const cap = loc.filter((p) => p.h > 7.9 && p.u < 0.5);
      expect(Math.max(...cap.map((p) => p.w)) - Math.min(...cap.map((p) => p.w)), `${at}: poste`).toBeGreaterThanOrEqual(1);
      // o braço sai do topo pra UM lado: de ponta a ponta tem ≥ 3,5 m além do poste, e nada vai pro outro lado
      const top = loc.filter((p) => p.h > 7.2);
      expect(Math.max(...top.map((p) => p.u)), `${at}: braço`).toBeGreaterThanOrEqual(3.5 + GALLOWS.post / 2);
      expect(Math.min(...loc.filter((p) => p.h > 1).map((p) => p.u)), `${at}: um lado só`).toBeGreaterThanOrEqual(-0.9); // o canto do poste de 1,2 m girado chega a 0,85
      // o corpo pendurado: longe do poste (3 m de céu), mais alto que largo, e a corda sobe até o braço
      const body = loc.filter((p) => p.u > GALLOWS.cageX - 0.9 && p.h > GALLOWS.feet - 0.05 && p.h < 6.4);
      expect(body.length, `${at}: corpo`).toBeGreaterThan(24);
      expect(Math.min(...body.map((p) => p.u)) - GALLOWS.post / 2, `${at}: vão de céu`).toBeGreaterThanOrEqual(1.5);
      // o corpo: ombros (topo do tronco) mais largos que a cabeça, que o pescoço e que os pés: é "gente", não bloco
      const widthAt = (h: number): number => {
        const u = body.filter((p) => Math.abs(p.h - h) < 0.06 && Math.abs(p.u - GALLOWS.cageX) < 1.2).map((p) => p.u);
        return Math.max(...u) - Math.min(...u);
      };
      expect(widthAt(GALLOWS.shoulders), `${at}: ombros`).toBeGreaterThanOrEqual(GALLOWS.cageW - 0.05);
      expect(widthAt(GALLOWS.head), `${at}: cabeça`).toBeLessThan(widthAt(GALLOWS.shoulders) - 0.4);
      // rodada 17: braços e pernas SOLTOS, cada um com vão de céu: as mãos abrem a mais de 1,2 m do eixo do corpo, dos dois lados, e os pés a mais de 0,4 m
      for (const sg of [-1, 1]) {
        expect(loc.filter((p) => p.h > 1.9 && p.h < 2.6 && Math.abs(p.u - GALLOWS.cageX) < 2.2 && sg * (p.u - GALLOWS.cageX) > 1.2).length, `${at}: mão ${sg}`).toBeGreaterThan(0);
        expect(loc.filter((p) => Math.abs(p.u - GALLOWS.cageX) < 1.5 && Math.abs(p.h - GALLOWS.feet) < 0.4 && sg * (p.u - GALLOWS.cageX) > 0.4).length, `${at}: pé ${sg}`).toBeGreaterThan(0);
      }
      // a escora: uma barra em diagonal entre o poste (embaixo, a 0,6 m dele) e o braço (em cima, a 2,8 m): os dois pés dela existem
      expect(loc.filter((p) => p.u > 0.2 && p.u < 1.1 && p.h > 4.2 && p.h < 5.3).length, `${at}: pé da escora no poste`).toBeGreaterThan(0);
      expect(loc.filter((p) => p.u > 2.3 && p.u < 3.3 && p.h > 6.3 && p.h < 7.5 && Math.abs(p.w) < 0.6).length, `${at}: pé da escora no braço`).toBeGreaterThan(0);
      const bodyH = Math.max(...body.map((p) => p.h)) - Math.min(...body.map((p) => p.h));
      const bodyW = Math.max(...body.map((p) => p.u)) - Math.min(...body.map((p) => p.u));
      expect(bodyH, `${at}: altura do corpo`).toBeGreaterThanOrEqual(1.1 * bodyW); // com os braços abertos (3,6 m) o corpo ainda é mais alto que largo
      const rope = loc.filter((p) => Math.abs(p.u - GALLOWS.cageX) < 0.2 && p.h > 6.3 && p.h < 7.1);
      expect(rope.length, `${at}: corda visível`).toBeGreaterThan(0);
      // sem segunda perna nem grade: abaixo do braço e do corpo (h < 2,9) só o poste (e a base baixa)
      for (const p of loc.filter((q) => q.h > 0.5 && q.h < GALLOWS.feet - 0.1)) expect(Math.hypot(p.u, p.w), `${at}: só um poste embaixo`).toBeLessThanOrEqual(1.1);
    }
  });

  it("cruzeiro: cruz latina, braços de 3 m a 2/3 do fuste (bem acima do meio), três degraus de 3,5 m", () => {
    for (const s of SCENERY.filter((q) => q.kind === "cruzeiro")) {
      const g = groundAt(s.x, s.z);
      const v = verts(s.x, s.z);
      expect(widestOf(v.filter((p) => p.y < g + 0.4)), `${s.name}: degraus`).toBeGreaterThanOrEqual(3.5);
      const arms = v.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) > 1.2);
      const ys = arms.filter((p) => p.y > g + 1.2).map((p) => p.y - g);
      expect(Math.min(...ys), `${s.name}: braços não descem de 3,9 m`).toBeGreaterThanOrEqual(3.9);
      expect(Math.max(...ys), `${s.name}: braços não passam de 5,5 m`).toBeLessThanOrEqual(5.5);
      expect(widestOf(v.filter((p) => p.y > g + 3.9 && p.y < g + 5.5)), `${s.name}: braços de 3 m`).toBeGreaterThanOrEqual(3);
      // proporção de cruz latina: o fuste (a parte acima dos braços) é mais da quinta parte da altura e os braços mais largos que o fuste
      expect(Math.max(...v.map((p) => p.y)) - g - Math.max(...ys), s.name).toBeGreaterThanOrEqual(0.9);
    }
  });

  it("a geometria é finita, e a malha é toda tinta (faixa clara sumia no papel do chão em print a 40 e 70 m)", () => {
    for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    const col = mesh.geometry.getAttribute("color");
    for (let i = 0; i < col.count; i++) expect(col.getX(i), `vértice ${i}`).toBeLessThan(0.15);
  });
});
