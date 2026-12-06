import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Site } from "../../lib/world/sites";
import { FIGURE_GEO_MATERIAL, NO_OUTLINE_LAYER } from "../obra";
import { buildStructure } from "../structures";

/** Cor das brasas, chamas e janelas acesas: saturada de propósito, o filtro lê como acento. */
export const GLOW_COLOR = 0xff6a18;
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
    if (key.startsWith(CUT_PREFIX)) mesh.userData.geoMaterial = FIGURE_GEO_MATERIAL;
    group.add(mesh);
  }
  if (glow.length) {
    const merged = mergeGeometries(glow);
    if (merged) {
      const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }));
      mesh.layers.set(NO_OUTLINE_LAYER);
      mesh.name = "sites:glow";
      group.add(mesh);
    }
  }
  for (const r of runes) {
    const mesh = new THREE.Mesh(r.geo, new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }));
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
