import * as THREE from "three";
import { FOREST_DENSE } from "../../lib/world/signReach";
import { forestAt, SNOW_LINE } from "../../lib/world/terrain";
import { variantOf } from "../../lib/world/scatter";
import type { Prop, PropKind } from "../../lib/world/types";
import type { World } from "../../lib/world/world";
import { NO_OUTLINE_LAYER } from "../obra";
import { buildProp, buildPropFar, PROP_FAR_KINDS, PROP_VARIANTS } from "../props";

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
/**
 * Árvores: dentro de mata densa não projetam sombra. Copa sobre copa cobria o chão inteiro de tinta e a mata de
 * dia lia como noite; sem a sombra o chão segue papel e tronco, bicho e sinal se recortam nele. Na borda e no
 * campo a sombra da árvore continua (é ela que assenta a árvore solta no chão).
 */
export const TREES: ReadonlySet<PropKind> = new Set(["pine", "pineTall", "birch", "deadTree"]);
/** A prop projeta sombra? Tudo de `CASTS`, menos árvore em mata densa (`FOREST_DENSE`). */
export function castsShadow(p: Pick<Prop, "kind" | "x" | "z">): boolean {
  return CASTS.has(p.kind) && !(TREES.has(p.kind) && forestAt(p.x, p.z) > FOREST_DENSE);
}
/**
 * Profundidade do mapa de sombra pra grupo MISTO (parte projeta, parte não): a instância com `casts` 0 sai do
 * passe (todos os vértices fora do recorte). Dividir o grupo em dois custava uma chamada de desenho a mais por
 * quadro nos passes de cor e de geometria, pra economizar só no passe de sombra, que roda de vez em quando.
 */
export const DEPTH_BY_INSTANCE = (() => {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float casts;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nif (casts < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
  };
  m.customProgramCacheKey = () => "prop:depthByInstance";
  return m;
})();
/**
 * Mesma geometria (índice e atributos são os MESMOS objetos, nada é copiado), mais o atributo por instância.
 * **Nunca dê `dispose()` nesta nem na base enquanto a outra estiver em uso**: o three solta os buffers atributo por
 * atributo, e os dois lados apontam pros mesmos. Hoje ninguém descarta (as geometrias vivem o jogo inteiro).
 */
function withCasts(base: THREE.BufferGeometry, casts: THREE.InstancedBufferAttribute): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex(base.index);
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.attributes[name]);
  for (const gr of base.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.boundingBox = base.boundingBox;
  g.boundingSphere = base.boundingSphere;
  g.setAttribute("casts", casts);
  return g;
}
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
/**
 * Lado (m) da célula dos tipos com versão distante: o modelo simples vale por célula, então um pedaço de
 * 128 m não mantém tudo no modelo cheio só porque um canto dele está perto. Os outros tipos ficam no pedaço.
 * 64 e não 32: medido no vau, 32 m rende ~20% menos triângulos mas quase dobra as chamadas de desenho (cada
 * célula é uma malha por tipo e variante); 64 m leva ~2/3 desse ganho com ~1/3 das chamadas a mais.
 */
export const PROP_FAR_CELL = 64;
/** Quanto andar (m) antes de reavaliar quais pedaços estão no alcance. */
const MOVE_STEP = 4;
/** Malhas montadas por chamada de `update` depois da primeira (a primeira monta tudo que está no alcance). */
const BUILDS_PER_UPDATE = 12;
/** Do alcance pra cima o tipo só some pelo pedaço; abaixo disso o shader também corta por instância. */
const SHADER_CULL_BELOW = 200;

/** Distância (m) da célula (ou pedaço) à câmera a partir da qual os tipos com versão distante trocam o modelo cheio pelo simples. */
export const FAR_ENTER = 125;
/** Volta ao modelo cheio abaixo disso (histerese: entre FAR_EXIT e FAR_ENTER vale o que já estava). */
export const FAR_EXIT = 110;

/** Escolha pura do nível de detalhe: `true` = versão distante. A faixa entre os limiares mantém `wasFar`. */
export function wantsFar(dist: number, wasFar: boolean): boolean {
  return wasFar ? dist > FAR_EXIT : dist > FAR_ENTER;
}

/** Props de uma célula, de um tipo e uma variante, com a caixa (x, z) que eles ocupam. */
export type PropGroup = {
  /** Pedaço de PROP_CHUNK em que a célula está (onde ela é achada em `update`). */
  cx: number;
  cz: number;
  kind: PropKind;
  variant: number;
  /** Quantas props do grupo projetam sombra (`castsShadow`): 0, todas, ou parte (grupo misto: `DEPTH_BY_INSTANCE`). */
  casting: number;
  props: Prop[];
  /** `castsShadow` de cada prop, na ordem de `props`: calculado uma vez aqui (o `forestAt` é ruído em oitavas) e reusado na marca por instância. */
  casts: boolean[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/**
 * Agrupa as props por (célula, tipo, variante): cada prop cai em exatamente um grupo. A célula é o pedaço de
 * PROP_CHUNK, ou, nos tipos com versão distante, uma de PROP_FAR_CELL dentro dele (o pedaço continua em cx, cz).
 */
export function groupProps(props: readonly Prop[]): PropGroup[] {
  const groups = new Map<string, PropGroup>();
  for (const p of props) {
    const cx = Math.floor(p.x / PROP_CHUNK);
    const cz = Math.floor(p.z / PROP_CHUNK);
    const variant = variantOf(p, PROP_VARIANTS[p.kind]);
    const sub = PROP_FAR_KINDS.has(p.kind) ? `${Math.floor(p.x / PROP_FAR_CELL)},${Math.floor(p.z / PROP_FAR_CELL)}` : `${cx},${cz}`;
    const key = `${sub},${p.kind},${variant}`;
    let g = groups.get(key);
    if (!g) {
      g = { cx, cz, kind: p.kind, variant, casting: 0, props: [], casts: [], minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
      groups.set(key, g);
    }
    const casts = castsShadow(p);
    g.props.push(p);
    g.casts.push(casts);
    if (casts) g.casting++;
    g.minX = Math.min(g.minX, p.x);
    g.maxX = Math.max(g.maxX, p.x);
    g.minZ = Math.min(g.minZ, p.z);
    g.maxZ = Math.max(g.maxZ, p.z);
  }
  return [...groups.values()];
}

/** Os dois materiais de um tipo: cor (Lambert) e geometria pro passe de normais (mesmo balanço). */
type Mats = { color: THREE.MeshLambertMaterial; geo: THREE.MeshNormalMaterial | null };
/** `mesh` é o modelo cheio (dono das matrizes); `far` o simples, montado só na primeira vez que precisa e com as mesmas matrizes. */
type Slot = { group: PropGroup; mesh: THREE.InstancedMesh | null; far: THREE.InstancedMesh | null; isFar: boolean };

const chunkIndex = (cx: number, cz: number): number => (cx + 512) * 1024 + (cz + 512);

/**
 * O mato do mundo, em malhas instanciadas por pedaço de 128 m (células de 64 m nos tipos com versão distante) × tipo × variante. Cada malha é montada
 * uma vez (quando o pedaço entra no alcance pela primeira vez) e depois só liga/desliga `visible` por
 * distância; o recorte por frustum fica com o three (esfera de cada malha). Nenhuma matriz é reescrita.
 */
export class PropField {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Slot[]>();
  private mats = new Map<PropKind, Mats>();
  private geos = new Map<string, THREE.BufferGeometry>();
  private farGeos = new Map<string, THREE.BufferGeometry>();
  private active: Slot[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  /** Sobrou malha por montar (orçamento do quadro estourou): reavalia no próximo update. */
  private pending = false;
  private first = true;
  /** Sobe a cada reavaliação do que aparece (quem projeta sombra pode ter entrado ou saído). */
  revision = 0;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private uniforms = { uTime: { value: 0 } };
  private maxRange = Math.max(...Object.values(PROP_RANGE));

  constructor(world: Pick<World, "props">) {
    for (const g of groupProps(world.props)) {
      const k = chunkIndex(g.cx, g.cz);
      let list = this.chunks.get(k);
      if (!list) this.chunks.set(k, (list = []));
      list.push({ group: g, mesh: null, far: null, isFar: false });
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
    const geo = new THREE.MeshNormalMaterial({ side: color.side }); // mesmo lado da cor (ver ObraPass.normalFor)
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

  private farGeometry(kind: PropKind, variant: number): THREE.BufferGeometry {
    const key = `${kind}:${variant}`;
    let g = this.farGeos.get(key);
    if (!g) {
      g = buildPropFar(kind, variant);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      this.farGeos.set(key, g);
    }
    return g;
  }

  /** Monta a malha de um grupo (uma vez): matrizes, cores, esfera de recorte, camadas e sombras. */
  private build(slot: Slot): THREE.InstancedMesh {
    const { kind, variant, props } = slot.group;
    const mats = this.materials(kind);
    const base = this.geometry(kind, variant);
    // grupo misto: o atributo por instância diz ao passe de sombra quem projeta
    const mixed = slot.group.casting > 0 && slot.group.casting < props.length;
    const flags = mixed ? new THREE.InstancedBufferAttribute(new Float32Array(props.length), 1) : null;
    const geo = flags ? withCasts(base, flags) : base;
    const mesh = new THREE.InstancedMesh(geo, mats.color, props.length);
    let maxScale = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, p.rot, 0);
      this.dummy.scale.setScalar(p.s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
      if (flags) flags.setX(i, slot.group.casts[i] ? 1 : 0);
      // neve nas alturas clareia a planta; e cada uma um tiquinho diferente da vizinha
      // a linha da neve é uma linha: numa faixa de poucos metros a árvore passa de tinta a papel (subindo aos
      // poucos, a encosta do cume era papel picado: cada pinheiro de um lado do limiar)
      const snow = THREE.MathUtils.smoothstep((p.y - SNOW_LINE + 6) / 24, 0.3, 0.45);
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
    mesh.castShadow = slot.group.casting > 0;
    if (flags) mesh.customDepthMaterial = DEPTH_BY_INSTANCE;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    if (NO_LINE.has(kind)) mesh.layers.set(NO_OUTLINE_LAYER);
    if (mats.geo) mesh.userData.geoMaterial = mats.geo;
    this.group.add(mesh);
    slot.mesh = mesh;
    return mesh;
  }

  /** Malha simples do grupo (uma vez): divide com a cheia as matrizes, as cores, a esfera e os materiais. */
  private buildFar(slot: Slot, near: THREE.InstancedMesh): THREE.InstancedMesh {
    const { kind, variant } = slot.group;
    const flags = near.geometry.getAttribute("casts");
    const base = this.farGeometry(kind, variant);
    const far = new THREE.InstancedMesh(flags instanceof THREE.InstancedBufferAttribute ? withCasts(base, flags) : base, near.material, near.count);
    far.instanceMatrix = near.instanceMatrix;
    far.instanceColor = near.instanceColor;
    far.boundingSphere = near.boundingSphere ? near.boundingSphere.clone() : null;
    far.frustumCulled = true;
    far.castShadow = near.castShadow;
    far.customDepthMaterial = near.customDepthMaterial;
    far.receiveShadow = near.receiveShadow;
    far.matrixAutoUpdate = false;
    far.visible = false;
    far.layers.mask = near.layers.mask;
    far.userData.geoMaterial = near.userData.geoMaterial;
    this.group.add(far);
    slot.far = far;
    return far;
  }

  update(x: number, z: number, time: number): void {
    this.uniforms.uTime.value = time;
    if (!this.pending && Math.hypot(x - this.lastX, z - this.lastZ) < MOVE_STEP) return;
    this.lastX = x;
    this.lastZ = z;
    this.pending = false;
    this.revision++;
    let budget = this.first ? Infinity : BUILDS_PER_UPDATE;
    this.first = false;

    for (const s of this.active) {
      if (s.mesh) s.mesh.visible = false;
      if (s.far) s.far.visible = false;
    }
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
          const d2 = dx * dx + dz * dz;
          if (d2 > r * r) continue;
          let mesh = s.mesh;
          if (!mesh) {
            if (budget <= 0) {
              this.pending = true;
              continue;
            }
            budget--;
            mesh = this.build(s);
          }
          let shown = mesh;
          if (PROP_FAR_KINDS.has(g.kind)) {
            const wantFar = wantsFar(Math.sqrt(d2), s.isFar);
            let far = s.far;
            if (wantFar && !far) {
              if (budget > 0) {
                budget--;
                far = this.buildFar(s, mesh);
              } else this.pending = true; // sem orçamento: segue com o cheio e tenta de novo no próximo update
            }
            s.isFar = wantFar && far !== null;
            if (s.isFar && far) shown = far;
          }
          shown.visible = true;
          this.active.push(s);
        }
      }
    }
  }
}
