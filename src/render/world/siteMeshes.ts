import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Site } from "../../lib/world/sites";
import { CUT_GEO_MATERIAL, NO_OUTLINE_LAYER } from "../obra";
import { buildStructure } from "../structures";

/** Cor das brasas, chamas e janelas acesas: saturada de propósito, o filtro lê como acento. */
export const GLOW_COLOR = 0xff6a18;
/**
 * Até onde (m da câmera) a brasa do mundo se desenha. O acento é pontuação com dono: DE DIA, uma célula vermelha a
 * 70 m ou mais, sem o mastro, o tripé ou a cabana que a segura legível, era "vermelho sem dono" (rodadas 14 e 15;
 * medido na 16: fogueira do eremita a 66 m, mastros de achado a 69, 138 e 193 m). De dia quem chama de longe é a
 * forma em tinta (torre, tripé, coluna de fumaça) e a brasa acende quando se chega perto. DE NOITE é o contrário:
 * a forma some e a luz ao longe é o chamariz. A torre de farol é a peça mais alta do vale e lê de mais longe.
 */
export const GLOW_FAR = {
  piece: { day: 60, night: 260 },
  tower: { day: 170, night: 420 },
  // olho de bicho: de dia só enquanto o corpo ainda se lê (o olho tem tamanho mínimo de ~1 célula a qualquer distância:
  // um lobo a 150 m era uma célula vermelha sem dono no meio do vale); de noite é o par de olhos no escuro
  eye: { day: 45, night: 140 },
} as const;
export type GlowKind = keyof typeof GLOW_FAR;
/** Alcance da brasa (m) pra um tanto de dia (0 noite .. 1 dia). */
export function glowReach(kind: GlowKind, day: number): number {
  const k = Math.min(1, Math.max(0, day));
  return GLOW_FAR[kind].night + (GLOW_FAR[kind].day - GLOW_FAR[kind].night) * k;
}
// um uniform por tipo, dividido por todos os materiais daquele tipo
const reach: Record<GlowKind, { value: number }> = { piece: { value: glowReach("piece", 1) }, tower: { value: glowReach("tower", 1) }, eye: { value: glowReach("eye", 1) } };
/** Chame uma vez por quadro com o tanto de dia: ajusta o alcance de toda brasa do mundo. */
export function setGlowDay(day: number): void {
  reach.piece.value = glowReach("piece", day);
  reach.tower.value = glowReach("tower", day);
  reach.eye.value = glowReach("eye", day);
}
/**
 * Material de brasa do mundo: não se desenha além do alcance do tipo. Mede a DISTÂNCIA até o olho (comprimento da posição
 * de vista, por varying), não a profundidade: com `1 / gl_FragCoord.w` o alcance crescia ~1,3 vez no canto da tela e uma
 * brasa a 65 m acendia e apagava ao girar a câmera.
 */
export function farGlowMaterial(kind: GlowKind): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.glowFar = reach[kind];
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", "varying float vGlowDist;\nvoid main() {")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vGlowDist = length(mvPosition.xyz);");
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", "uniform float glowFar;\nvarying float vGlowDist;\nvoid main() {\n  if (vGlowDist > glowFar) discard;");
  };
  m.customProgramCacheKey = () => "glow-dist";
  return m;
}
/** Nome das malhas de brilho das pedras rúnicas (`userData.at` diz onde cada uma está). */
export const RUNE_GLOW = "sites:rune";

/** Prefixo do nome das malhas de miúdos e marcos (as que o filtro recorta do chão). */
export const CUT_PREFIX = "recorte:";

/**
 * Todas as construções, já no lugar, fundidas numa malha por lugar (vila, forte...) pra pouca
 * chamada de desenho e recorte por lugar. As partes que brilham vão numa malha à parte, sem luz.
 */
export function buildSites(sites: readonly Site[]): THREE.Group {
  const group = new THREE.Group();
  const solid = new Map<string, THREE.BufferGeometry[]>();
  const glow: THREE.BufferGeometry[] = [];
  const runes: { x: number; z: number; geo: THREE.BufferGeometry }[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const s of sites) {
    const parts = buildStructure(s);
    m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.rot), new THREE.Vector3(1, 1, 1));
    // o pedaço de mundo em que cai: lugares têm o seu; o resto, por quadrado de 128 m
    const tile = `${Math.floor(s.x / 128)},${Math.floor(s.z / 128)}`;
    const key = s.cut ? `${CUT_PREFIX}${tile}` : (s.place ?? tile);
    const g = parts.solid.clone().applyMatrix4(m);
    let list = solid.get(key);
    if (!list) solid.set(key, (list = []));
    list.push(g);
    if (parts.glow) {
      const lit = onlyPosition(parts.glow.clone().applyMatrix4(m));
      // os sulcos da pedra rúnica só acendem de noite (e apagam depois do toque): malha própria por pedra
      if (s.kind === "runestone") runes.push({ x: s.x, z: s.z, geo: lit });
      else glow.push(lit);
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const [key, list] of solid) {
    const merged = mergeGeometries(list.map(onlyPNC));
    if (!merged) throw new Error(`não deu pra fundir as construções de ${key}`);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `sites:${key}`;
    // miúdos e marcos: classe de figura no passe de geometria (aro de papel na sombra, silhueta ao longe)
    if (key.startsWith(CUT_PREFIX)) mesh.userData.geoMaterial = CUT_GEO_MATERIAL;
    group.add(mesh);
  }
  if (glow.length) {
    const merged = mergeGeometries(glow);
    if (merged) {
      const mesh = new THREE.Mesh(merged, farGlowMaterial("piece"));
      mesh.layers.set(NO_OUTLINE_LAYER);
      mesh.name = "sites:glow";
      group.add(mesh);
    }
  }
  for (const r of runes) {
    const mesh = new THREE.Mesh(r.geo, farGlowMaterial("piece"));
    mesh.layers.set(NO_OUTLINE_LAYER);
    mesh.name = RUNE_GLOW;
    mesh.userData.at = { x: r.x, z: r.z };
    mesh.visible = false;
    group.add(mesh);
  }
  return group;
}

/** Só posição, normal e cor (o que a fusão exige que todas tenham igual). */
function onlyPNC(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "color") out.deleteAttribute(name);
  }
  if (!out.getAttribute("normal")) out.computeVertexNormals();
  if (!out.getAttribute("color")) {
    const n = out.getAttribute("position").count;
    out.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.6), 3));
  }
  return out;
}

function onlyPosition(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) if (name !== "position") out.deleteAttribute(name);
  return out;
}
