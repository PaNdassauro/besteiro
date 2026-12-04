import * as THREE from "three";
import { SNOW_LINE } from "../../lib/world/terrain";
import { variantOf } from "../../lib/world/scatter";
import { PROP_KINDS, type Prop, type PropKind } from "../../lib/world/types";
import { CHUNK, chunkKey, type World } from "../../lib/world/world";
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

type Slot = { mesh: THREE.InstancedMesh; kind: PropKind; variant: number };

/**
 * O mato do mundo, desenhado em malhas instanciadas (uma por tipo e variante) que só carregam
 * o que está a menos de PROP_RANGE do jogador. Recarrega quando ele anda uns metros.
 */
export class PropField {
  readonly group = new THREE.Group();
  private slots = new Map<string, Slot>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();
  private uniforms = { uTime: { value: 0 } };

  constructor(private world: World) {
    const counts = new Map<string, number>();
    for (const p of world.props) {
      const key = `${p.kind}:${variantOf(p, PROP_VARIANTS[p.kind])}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const kind of PROP_KINDS) {
      const mat = this.material(SWAYS[kind]);
      for (let v = 0; v < PROP_VARIANTS[kind]; v++) {
        const cap = counts.get(`${kind}:${v}`) ?? 0;
        if (cap === 0) continue;
        const mesh = new THREE.InstancedMesh(buildProp(kind, v), mat, cap);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = CASTS.has(kind);
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (NO_LINE.has(kind)) mesh.layers.set(NO_OUTLINE_LAYER);
        this.slots.set(`${kind}:${v}`, { mesh, kind, variant: v });
        this.group.add(mesh);
      }
    }
  }

  /** Lambert com cor por vértice e um balanço de vento no vértice (proporcional à altura). */
  private material(sway: number): THREE.MeshLambertMaterial {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (sway > 0) {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.uniforms.uTime;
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
      };
      m.customProgramCacheKey = () => `sway${sway}`;
    }
    return m;
  }

  update(x: number, z: number, time: number): void {
    this.uniforms.uTime.value = time;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < 8) return;
    this.lastX = x;
    this.lastZ = z;
    for (const s of this.slots.values()) s.mesh.count = 0;

    const maxR = Math.max(...Object.values(PROP_RANGE));
    const c0x = Math.floor((x - maxR) / CHUNK);
    const c1x = Math.floor((x + maxR) / CHUNK);
    const c0z = Math.floor((z - maxR) / CHUNK);
    const c1z = Math.floor((z + maxR) / CHUNK);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.world.chunks.get(chunkKey(cx, cz));
        if (!list) continue;
        // distância do jogador ao pedaço: descarta o pedaço inteiro se nada nele alcança
        const nx = Math.max(cx * CHUNK, Math.min(x, (cx + 1) * CHUNK));
        const nz = Math.max(cz * CHUNK, Math.min(z, (cz + 1) * CHUNK));
        const dc = Math.hypot(nx - x, nz - z);
        if (dc > maxR) continue;
        for (const p of list) {
          const r = PROP_RANGE[p.kind];
          if (dc > r) continue;
          const dx = p.x - x;
          const dz = p.z - z;
          if (dx * dx + dz * dz > r * r) continue;
          this.place(p);
        }
      }
    }
    for (const s of this.slots.values()) {
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
    }
  }

  private place(p: Prop): void {
    const v = variantOf(p, PROP_VARIANTS[p.kind]);
    const slot = this.slots.get(`${p.kind}:${v}`);
    if (!slot) return;
    const m = slot.mesh;
    const i = m.count++;
    this.dummy.position.set(p.x, p.y, p.z);
    this.dummy.rotation.set(0, p.rot, 0);
    this.dummy.scale.setScalar(p.s);
    this.dummy.updateMatrix();
    m.setMatrixAt(i, this.dummy.matrix);
    // neve nas alturas clareia a planta; e cada uma um tiquinho diferente da vizinha
    const snow = Math.min(1, Math.max(0, (p.y - SNOW_LINE + 6) / 24));
    const jitter = 0.88 + 0.24 * ((p.rot * 1.37) % 1);
    this.color.setScalar(jitter * (1 + 1.3 * snow));
    m.setColorAt(i, this.color);
  }
}
