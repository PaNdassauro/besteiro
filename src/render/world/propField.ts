import * as THREE from "three";
import { SNOW_LINE } from "../../lib/world/terrain";
import { variantOf } from "../../lib/world/scatter";
import type { Prop, PropKind } from "../../lib/world/types";
import type { World } from "../../lib/world/world";
import { NO_OUTLINE_LAYER } from "../obra";
import { buildProp, PROP_VARIANTS } from "../props";

/** Até onde cada tipo aparece (m). O miúdo some cedo; árvore e pedregulho vão até a névoa. */
export const PROP_RANGE: Record<PropKind, number> = {
  pine: 300,
  pineTall: 300,
  birch: 260,
  deadTree: 260,
  boulder: 260,
  rock: 130,
  bush: 110,
  log: 150,
  stump: 90,
  fern: 60,
  reeds: 70,
  grass: 46,
  flowers: 46,
};

/** Miúdo demais pra ganhar contorno: viraria risco em toda célula do chão. */
const NO_LINE: ReadonlySet<PropKind> = new Set(["grass", "flowers", "fern", "reeds"]);
const CASTS: ReadonlySet<PropKind> = new Set(["pine", "pineTall", "birch", "deadTree", "boulder", "rock", "log", "bush", "stump"]);
/** Folhagem que balança com o vento (o topo mais que a base). */
const SWAYS: Record<PropKind, number> = {
  pine: 0.05,
  pineTall: 0.06,
  birch: 0.08,
  deadTree: 0.03,
  boulder: 0,
  rock: 0,
  bush: 0.12,
  log: 0,
  stump: 0,
  fern: 0.18,
  reeds: 0.25,
  grass: 0.3,
  flowers: 0.3,
};

/** Lado do pedaço de desenho (m): uma malha instanciada por pedaço × tipo × variante. */
export const PROP_CHUNK = 128;
/** Quanto andar (m) antes de reavaliar quais pedaços estão no alcance. */
const MOVE_STEP = 4;
/** Malhas montadas por chamada de `update` depois da primeira (a primeira monta tudo que está no alcance). */
const BUILDS_PER_UPDATE = 12;
/** Do alcance pra cima o tipo só some pelo pedaço; abaixo disso o shader também corta por instância. */
const SHADER_CULL_BELOW = 200;

/** Props de um pedaço, de um tipo e uma variante, com a caixa (x, z) que eles ocupam. */
export type PropGroup = {
  cx: number;
  cz: number;
  kind: PropKind;
  variant: number;
  props: Prop[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/** Agrupa as props por (pedaço de PROP_CHUNK, tipo, variante): cada prop cai em exatamente um grupo. */
export function groupProps(props: readonly Prop[]): PropGroup[] {
  const groups = new Map<string, PropGroup>();
  for (const p of props) {
    const cx = Math.floor(p.x / PROP_CHUNK);
    const cz = Math.floor(p.z / PROP_CHUNK);
    const variant = variantOf(p, PROP_VARIANTS[p.kind]);
    const key = `${cx},${cz},${p.kind},${variant}`;
    let g = groups.get(key);
    if (!g) {
      g = { cx, cz, kind: p.kind, variant, props: [], minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      groups.set(key, g);
    }
    g.props.push(p);
    g.minX = Math.min(g.minX, p.x);
    g.maxX = Math.max(g.maxX, p.x);
    g.minZ = Math.min(g.minZ, p.z);
    g.maxZ = Math.max(g.maxZ, p.z);
  }
  return [...groups.values()];
}

/** Os dois materiais de um tipo: cor (Lambert) e geometria pro passe de normais (mesmo balanço). */
type Mats = { color: THREE.MeshLambertMaterial; geo: THREE.MeshNormalMaterial | null };
type Slot = { group: PropGroup; mesh: THREE.InstancedMesh | null };

const chunkIndex = (cx: number, cz: number): number => (cx + 512) * 1024 + (cz + 512);

/**
 * O mato do mundo, em malhas instanciadas por pedaço de 64 m × tipo × variante. Cada malha é montada
 * uma vez (quando o pedaço entra no alcance pela primeira vez) e depois só liga/desliga `visible` por
 * distância; o recorte por frustum fica com o three (esfera de cada malha). Nenhuma matriz é reescrita.
 */
export class PropField {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Slot[]>();
  private mats = new Map<PropKind, Mats>();
  private geos = new Map<string, THREE.BufferGeometry>();
  private active: Slot[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  /** Sobrou malha por montar (orçamento do quadro estourou): reavalia no próximo update. */
  private pending = false;
  private first = true;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private uniforms = { uTime: { value: 0 } };
  private maxRange = Math.max(...Object.values(PROP_RANGE));

  constructor(world: World) {
    for (const g of groupProps(world.props)) {
      const k = chunkIndex(g.cx, g.cz);
      let list = this.chunks.get(k);
      if (!list) this.chunks.set(k, (list = []));
      list.push({ group: g, mesh: null });
    }
  }

  private materials(kind: PropKind): Mats {
    let m = this.mats.get(kind);
    if (!m) {
      m = this.makeMaterials(SWAYS[kind], PROP_RANGE[kind]);
      this.mats.set(kind, m);
    }
    return m;
  }

  /** Corta no vertex shader o que passou do alcance do tipo (o pedaço inteiro passa um pouco). */
  private shaderPatch(sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }, sway: number, range: number): void {
    sh.uniforms.uTime = this.uniforms.uTime;
    const cull = range < SHADER_CULL_BELOW;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 wp = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float ph = wp.x * 0.13 + wp.z * 0.11;
          float k = ${sway.toFixed(3)} * max(transformed.y, 0.0);
          transformed.x += k * (sin(uTime * 1.3 + ph) + 0.4 * sin(uTime * 3.1 + ph * 2.0));
          transformed.z += k * 0.6 * cos(uTime * 1.1 + ph * 1.3);
        #endif`,
      );
    if (cull) {
      sh.vertexShader = sh.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        #ifdef USE_INSTANCING
          vec2 dcam = instanceMatrix[3].xz - cameraPosition.xz;
          if (dot(dcam, dcam) > ${(range * range).toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #endif`,
      );
    }
  }

  /**
   * Lambert com cor por vértice e balanço de vento (proporcional à altura). Quem balança ganha um
   * MeshNormalMaterial com o MESMO deslocamento (uniform de tempo compartilhado) em `userData.geoMaterial`
   * da malha: o passe de normais do filtro usa esse, e o contorno balança junto com a cor.
   */
  private makeMaterials(sway: number, range: number): Mats {
    const color = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (sway <= 0) return { color, geo: null };
    const key = `prop:${sway}:${range < SHADER_CULL_BELOW ? range : 0}`;
    color.onBeforeCompile = (sh) => this.shaderPatch(sh, sway, range);
    color.customProgramCacheKey = () => key;
    const geo = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    geo.onBeforeCompile = (sh) => this.shaderPatch(sh, sway, range);
    geo.customProgramCacheKey = () => `${key}:geo`;
    return { color, geo };
  }

  private geometry(kind: PropKind, variant: number): THREE.BufferGeometry {
    const key = `${kind}:${variant}`;
    let g = this.geos.get(key);
    if (!g) {
      g = buildProp(kind, variant);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      this.geos.set(key, g);
    }
    return g;
  }

  /** Monta a malha de um grupo (uma vez): matrizes, cores, esfera de recorte, camadas e sombras. */
  private build(slot: Slot): THREE.InstancedMesh {
    const { kind, variant, props } = slot.group;
    const mats = this.materials(kind);
    const geo = this.geometry(kind, variant);
    const mesh = new THREE.InstancedMesh(geo, mats.color, props.length);
    let maxScale = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.rot, 0);
      this.dummy.scale.setScalar(p.s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      // neve nas alturas clareia a planta; e cada uma um tiquinho diferente da vizinha
      const snow = Math.min(1, Math.max(0, (p.y - SNOW_LINE + 6) / 24));
      const jitter = 0.88 + 0.24 * ((p.rot * 1.37) % 1);
      this.color.setScalar(jitter * (1 + 1.3 * snow));
      mesh.setColorAt(i, this.color);
      maxScale = Math.max(maxScale, p.s);
    }
    // esfera que cobre as instâncias (cada uma com a altura do modelo) e a folga do balanço
    mesh.computeBoundingSphere();
    const sphere = mesh.boundingSphere;
    if (sphere) {
      const h = geo.boundingBox ? Math.max(geo.boundingBox.max.y, 0) : 0;
      sphere.radius += SWAYS[kind] * h * maxScale * 1.5;
    }
    mesh.frustumCulled = true;
    mesh.castShadow = CASTS.has(kind);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    if (NO_LINE.has(kind)) mesh.layers.set(NO_OUTLINE_LAYER);
    if (mats.geo) mesh.userData.geoMaterial = mats.geo;
    this.group.add(mesh);
    slot.mesh = mesh;
    return mesh;
  }

  update(x: number, z: number, time: number): void {
    this.uniforms.uTime.value = time;
    if (!this.pending && Math.hypot(x - this.lastX, z - this.lastZ) < MOVE_STEP) return;
    this.lastX = x;
    this.lastZ = z;
    this.pending = false;
    let budget = this.first ? Infinity : BUILDS_PER_UPDATE;
    this.first = false;

    for (const s of this.active) if (s.mesh) s.mesh.visible = false;
    this.active.length = 0;

    const maxR = this.maxRange;
    const c0x = Math.floor((x - maxR) / PROP_CHUNK);
    const c1x = Math.floor((x + maxR) / PROP_CHUNK);
    const c0z = Math.floor((z - maxR) / PROP_CHUNK);
    const c1z = Math.floor((z + maxR) / PROP_CHUNK);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.chunks.get(chunkIndex(cx, cz));
        if (!list) continue;
        for (const s of list) {
          const g = s.group;
          // distância do jogador à caixa que as props do grupo ocupam
          const dx = Math.max(g.minX - x, 0, x - g.maxX);
          const dz = Math.max(g.minZ - z, 0, z - g.maxZ);
          const r = PROP_RANGE[g.kind];
          if (dx * dx + dz * dz > r * r) continue;
          let mesh = s.mesh;
          if (!mesh) {
            if (budget <= 0) {
              this.pending = true;
              continue;
            }
            budget--;
            mesh = this.build(s);
          }
          mesh.visible = true;
          this.active.push(s);
        }
      }
    }
  }
}
