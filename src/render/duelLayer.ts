import * as THREE from "three";
import type { GameEvent, State } from "../lib/game";
import { T } from "../lib/tuning";
import type { V3 } from "../lib/vec";
import { DragonModel } from "./dragonModel";
import { NO_OUTLINE_LAYER } from "./obra";

const MAX_BURNS = 180;
const BOLT_COLOR = new THREE.Color(0x9affd0);
const FOCUS_COLOR = new THREE.Color(0xffd040);
const MAX_BOLTS = 64;
const MAX_FIRE = 256;
const MAX_SPARKS = 256;
const MAX_WAVES = 4;

type Spark = { pos: THREE.Vector3; vel: THREE.Vector3; ttl: number; color: THREE.Color };

/** Cor por instância já na criação: o primeiro `setColorAt` mudaria o programa do shader no meio do duelo. */
function withInstanceColor(m: THREE.InstancedMesh, max: number): void {
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  m.instanceColor.setUsage(THREE.DynamicDrawUsage);
}

const set = (v: THREE.Vector3, a: V3): THREE.Vector3 => v.set(a.x, a.y, a.z);

/**
 * Fecha o quadro de uma malha instanciada com `n` instâncias vivas: sem nenhuma ela some (nada de
 * desenho com `count = 0`) e o buffer não sobe; com alguma, marca o buffer pra subir.
 */
function commit(m: THREE.InstancedMesh, n: number): void {
  m.count = n;
  m.visible = n > 0;
  if (n === 0) return;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

/**
 * Os elementos da luta contra o dragão como um grupo reaproveitável (o chão, a luz e a câmera são
 * de quem usa). Tudo em coordenadas locais da arena: centro na origem, chão em y = 0.
 */
export class DuelLayer {
  readonly group = new THREE.Group();
  /** Tremor de câmera pedido pelos últimos eventos (0..1); decai com o tempo, quem usa aplica. */
  shake = 0;

  private dragon = new DragonModel();
  private bolts: THREE.InstancedMesh;
  private fire: THREE.InstancedMesh;
  private sparkMesh: THREE.InstancedMesh;
  private burnMesh: THREE.InstancedMesh;
  /** Faíscas pré-alocadas: as `sparkN` primeiras estão vivas (sem alocar nem filtrar por quadro). */
  private sparks: Spark[] = Array.from({ length: MAX_SPARKS }, () => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    ttl: 0,
    color: new THREE.Color(),
  }));
  private sparkN = 0;
  private waves: THREE.Mesh[] = [];
  private dummy = new THREE.Object3D();
  private dir = new THREE.Vector3();

  constructor() {
    this.group.add(this.dragon.group);

    this.bolts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.1, 0.1, 2.2, 5).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BOLTS,
    );
    this.fire = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.75, 1),
      new THREE.MeshBasicMaterial({ color: 0xffc050, fog: false }),
      MAX_FIRE,
    );
    this.sparkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      MAX_SPARKS,
    );
    // chão em chamas: base amarela, ponta vermelho-escura (o degradê vira glifos diferentes)
    const flameCone = new THREE.ConeGeometry(1, 1, 5, 4).translate(0, 0.5, 0);
    const ys = flameCone.getAttribute("position");
    const tones: number[] = [];
    for (let i = 0; i < ys.count; i++) {
      const y = ys.getY(i);
      tones.push(1 - 0.45 * y, 0.8 * (1 - y) ** 1.5, 0.1 * (1 - y));
    }
    flameCone.setAttribute("color", new THREE.Float32BufferAttribute(tones, 3));
    this.burnMesh = new THREE.InstancedMesh(
      flameCone,
      new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
      MAX_BURNS,
    );
    withInstanceColor(this.bolts, MAX_BOLTS);
    withInstanceColor(this.sparkMesh, MAX_SPARKS);
    for (const m of [this.bolts, this.fire, this.sparkMesh, this.burnMesh]) {
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false; // só aparece quando houver instância viva
      this.group.add(m);
    }
    for (const m of [this.fire, this.sparkMesh, this.burnMesh]) m.layers.set(NO_OUTLINE_LAYER);

    const waveGeo = new THREE.CylinderGeometry(1, 1, T.waveHeight, 64, 1, true).translate(0, T.waveHeight / 2, 0);
    const waveMat = new THREE.MeshBasicMaterial({ color: 0xff5ad0, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = new THREE.Mesh(waveGeo, waveMat);
      w.visible = false;
      this.waves.push(w);
      this.group.add(w);
    }
  }

  private burst(pos: V3, n: number, color: number, speed: number): void {
    for (let i = 0; i < n && this.sparkN < MAX_SPARKS; i++) {
      const k = this.sparks[this.sparkN++];
      this.dir.randomDirection();
      this.dir.y = Math.abs(this.dir.y);
      k.pos.set(pos.x, pos.y, pos.z);
      k.vel.copy(this.dir).multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      k.ttl = 0.35 + Math.random() * 0.35;
      k.color.setHex(color);
    }
  }

  private react(events: readonly GameEvent[]): void {
    for (const e of events) {
      if (e.type === "hit") this.burst(e.pos, e.crit ? 22 : 10, e.crit ? 0xffe060 : 0x9affd0, e.crit ? 16 : 10);
      else if (e.type === "hurt") this.shake = Math.max(this.shake, 0.5);
      else if (e.type === "slam") {
        this.shake = Math.max(this.shake, 1);
        this.burst(e.pos, 30, 0xffb060, 14);
      } else if (e.type === "roar" || e.type === "enrage") this.shake = Math.max(this.shake, 0.35);
      else if (e.type === "snap") this.shake = Math.max(this.shake, 0.18);
    }
  }

  /**
   * Desenha o estado do duelo; `events` são os eventos deste quadro. `camera` (opcional) é a posição da
   * câmera, pra o acento do dragão crescer com a distância; sem ela o modelo usa a última câmera que o desenhou.
   */
  update(s: State, events: readonly GameEvent[], dt: number, clock: number, camera?: THREE.Vector3): void {
    this.react(events);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.dragon.group.visible = true;
    this.dragon.update(s.dragon, clock, dt, camera);

    // virotes
    let n = 0;
    for (const b of s.bolts) {
      if (n >= MAX_BOLTS) break;
      set(this.dummy.position, b.pos);
      this.dummy.scale.set(b.focus ? 2.2 : 1, b.focus ? 2.2 : 1, b.focus ? 1.6 : 1);
      this.dummy.lookAt(b.pos.x + b.vel.x, b.pos.y + b.vel.y, b.pos.z + b.vel.z);
      this.dummy.updateMatrix();
      this.bolts.setMatrixAt(n, this.dummy.matrix);
      this.bolts.setColorAt(n++, b.focus ? FOCUS_COLOR : BOLT_COLOR);
    }
    commit(this.bolts, n);

    // chão em chamas: três línguas de fogo por foco
    n = 0;
    this.dummy.rotation.set(0, 0, 0);
    for (let i = 0; i < s.burns.length; i++) {
      const b = s.burns[i];
      for (let k = 0; k < 3 && n < MAX_BURNS; k++) {
        const a = i * 2.4 + k * 2.1;
        const fade = Math.min(1, b.ttl * 2);
        const flick = 0.75 + 0.45 * Math.sin(clock * (11 + k * 3) + i * 1.3 + k);
        this.dummy.position.set(b.x + Math.cos(a) * b.r * 0.45, 0, b.z + Math.sin(a) * b.r * 0.45);
        this.dummy.scale.set(b.r * 0.45 * fade, (0.7 + k * 0.35) * flick * fade, b.r * 0.45 * fade);
        this.dummy.updateMatrix();
        this.burnMesh.setMatrixAt(n++, this.dummy.matrix);
      }
    }
    commit(this.burnMesh, n);

    // bolas de fogo
    n = 0;
    this.dummy.rotation.set(0, 0, 0);
    for (const f of s.fireballs) {
      if (n >= MAX_FIRE) break;
      set(this.dummy.position, f.pos);
      this.dummy.scale.setScalar(0.85 + 0.3 * Math.sin(clock * 30 + n * 1.7));
      this.dummy.updateMatrix();
      this.fire.setMatrixAt(n++, this.dummy.matrix);
    }
    commit(this.fire, n);

    // faíscas (só visuais, vivem aqui)
    n = 0;
    // as que acabaram saem trocando de lugar com a última viva (a ordem não importa)
    for (let i = 0; i < this.sparkN; ) {
      if ((this.sparks[i].ttl -= dt) > 0) {
        i++;
        continue;
      }
      const dead = this.sparks[i];
      this.sparks[i] = this.sparks[--this.sparkN];
      this.sparks[this.sparkN] = dead;
    }
    for (let i = 0; i < this.sparkN; i++) {
      const k = this.sparks[i];
      k.vel.y -= 18 * dt;
      k.pos.addScaledVector(k.vel, dt);
      this.dummy.position.copy(k.pos);
      this.dummy.scale.setScalar(Math.min(1, k.ttl * 3));
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(n, this.dummy.matrix);
      this.sparkMesh.setColorAt(n++, k.color);
    }
    commit(this.sparkMesh, n);

    // ondas de choque
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      const sw = s.waves[i];
      w.visible = !!sw;
      if (sw) {
        w.position.set(sw.x, 0, sw.z);
        w.scale.set(Math.max(0.01, sw.r), 1, Math.max(0.01, sw.r));
      }
    }
  }

  /** Esconde tudo (sem duelo). */
  clear(): void {
    this.dragon.group.visible = false;
    for (const m of [this.bolts, this.fire, this.sparkMesh, this.burnMesh]) commit(m, 0);
    for (const w of this.waves) w.visible = false;
    this.sparkN = 0;
    this.shake = 0;
  }
}
