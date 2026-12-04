import * as THREE from "three";
import { dayK } from "../lib/daylight";
import type { GameEvent } from "../lib/game";
import { yawTo } from "../lib/hud";
import { summit, type Overworld } from "../lib/overworld";
import { ACTOR, type Actor } from "../lib/rpg/actors";
import { npcs, type NpcDef } from "../lib/rpg/story";
import { T } from "../lib/tuning";
import type { V3 } from "../lib/vec";
import { crypt, CRYPT_Y } from "../lib/world/crypt";
import { groundAt } from "../lib/world/field";
import { world } from "../lib/world/world";
import { ActorModel, REST, type Pose } from "./actorModels";
import { Crossbow } from "./crossbow";
import { DuelLayer } from "./duelLayer";
import { NO_OUTLINE_LAYER, ObraPass, PALETTES, SILHOUETTE_LAYER, type Palette } from "./obra";
import { buildCrypt } from "./world/cryptMesh";
import { PropField } from "./world/propField";
import { buildSites, GLOW_COLOR } from "./world/siteMeshes";
import { Sky } from "./world/sky";
import { buildFarTerrain, buildTerrainTiles, detailTexture } from "./world/terrainMesh";
import { Water } from "./world/water";

const ACTOR_RANGE = 150; // além disso o bicho nem ganha modelo
const NPC_RANGE = 130;
const MAX_SHOTS = 96;
const TORCHES = 4; // luzes de tocha acesas ao mesmo tempo (as mais próximas)
const FOG_NEAR = 25;
const FOG_FAR = 300;

type Body = { model: ActorModel; pose: Pose };

/** Desenha o mundo aberto: relevo, mato, construções, gente, bichos, cripta e duelo → filtro Obra Dinn. */
export class WorldView {
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1400);
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private obra = new ObraPass();
  private sky = new Sky();
  private props: PropField;
  private water = new Water();
  private bow = new Crossbow();
  private lantern = new THREE.PointLight(0xffd8a0, 0, 16, 1.6);
  private outdoors = new THREE.Group();
  private cryptGroup = new THREE.Group();
  private torches: THREE.PointLight[] = [];
  private duel = new DuelLayer();
  private actors = new Map<number, Body>();
  private folk = new Map<string, Body>();
  private shots: THREE.InstancedMesh;
  private sack: THREE.Mesh;
  private dummy = new THREE.Object3D();
  private focusV = new THREE.Vector3();
  private fog = new THREE.Fog(0x000000, FOG_NEAR, FOG_FAR);
  private clock = 0;
  private bob = 0;
  private aimK = 0;
  private width = 1;
  private height = 1;
  cellH = 11;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap; // sombra dura: casa com o 1 bit
    this.renderer.shadowMap.autoUpdate = false;
    // névoa cedo: de dia o longe clareia até virar papel (perspectiva aérea); de noite some no preto
    this.scene.fog = this.fog;
    this.camera.rotation.order = "YXZ";
    this.camera.layers.enable(NO_OUTLINE_LAYER);
    this.camera.layers.enable(SILHOUETTE_LAYER);
    this.scene.add(this.camera);

    const w = world();
    const detail = detailTexture();
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    // o relevo recebe sombra mas não projeta: são 346 mil triângulos a menos no mapa de sombra
    const ground = buildTerrainTiles(new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
    const far = new THREE.Mesh(buildFarTerrain(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    far.receiveShadow = false;
    this.props = new PropField(w);
    this.outdoors.add(ground, far, this.props.group, buildSites(w.sites), this.water.group, this.sky.group);
    this.scene.add(this.outdoors, ...this.sky.lights());

    // a cripta: 400 m abaixo do vale, só aparece quando se está nela
    const cg = buildCrypt();
    const stone = new THREE.Mesh(cg.solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
    stone.receiveShadow = true;
    const flames = new THREE.Mesh(cg.glow, new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }));
    flames.layers.set(NO_OUTLINE_LAYER);
    this.cryptGroup.add(stone, flames);
    this.cryptGroup.visible = false;
    this.scene.add(this.cryptGroup);
    for (let i = 0; i < TORCHES; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 15, 1.4);
      this.torches.push(l);
      this.scene.add(l);
    }

    // o duelo: a arena é o cume
    const c = summit();
    this.duel.group.position.set(c.x, c.y, c.z);
    this.duel.group.visible = false;
    this.scene.add(this.duel.group);

    // virotes e flechas no ar e cravados: uma haste fina, sem luz (o contorno a desenha)
    this.shots = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.9, 4).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      MAX_SHOTS,
    );
    this.shots.frustumCulled = false;
    this.shots.count = 0;
    this.scene.add(this.shots);

    // o saco de ouro que fica onde o besteiro caiu
    this.sack = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.42, 0).scale(1, 0.8, 1),
      new THREE.MeshLambertMaterial({ color: 0xc8c8c8, flatShading: true }),
    );
    this.sack.castShadow = true;
    this.sack.visible = false;
    this.scene.add(this.sack);

    this.bow.group.scale.setScalar(0.7);
    // a besta é uma silhueta chapada: madeira em tinta lisa, ferro em papel liso, contorno por fora.
    // sem luz da cena (na sombra ela sumiria) e sem cor (latão saturado viraria acento)
    const flat = new Set<THREE.Material>();
    this.bow.group.traverse((o) => {
      o.layers.set(SILHOUETTE_LAYER);
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshLambertMaterial && !flat.has(m)) {
        flat.add(m);
        const hsl = { h: 0, s: 0, l: 0 };
        m.color.getHSL(hsl);
        m.color.setScalar(0);
        m.emissive.setScalar(hsl.l > 0.5 ? 1 : 0);
        m.fog = false;
      }
    });
    this.camera.add(this.bow.group, this.lantern);
    this.lantern.position.set(0.3, 0.2, -0.2);
    this.resize();
  }

  get palette(): Palette {
    return PALETTES[this.obra.palette];
  }

  setPalette(i: number): Palette {
    return this.obra.setPalette(i);
  }

  cyclePalette(): Palette {
    return this.obra.setPalette(this.obra.palette + 1);
  }

  toggleEdges(): void {
    this.obra.edges = !this.obra.edges;
  }

  tune(k: Parameters<ObraPass["tune"]>[0]): void {
    this.obra.tune(k);
  }

  setCell(cellH: number): void {
    this.cellH = Math.min(28, Math.max(7, cellH));
    this.resize();
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    this.width = canvas.clientWidth || window.innerWidth;
    this.height = canvas.clientHeight || window.innerHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.obra.setSize(this.width, this.height, this.cellH, ratio);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Ponto do mundo → pixel da tela (null se está atrás da câmera). */
  project(p: V3): { x: number; y: number } | null {
    const v = this.focusV.set(p.x, p.y, p.z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
  }

  private body(a: Actor): Body {
    let b = this.actors.get(a.id);
    if (!b) {
      b = { model: new ActorModel(a.kind), pose: { ...REST } };
      this.actors.set(a.id, b);
      this.scene.add(b.model.group);
    }
    return b;
  }

  private drawActors(s: Overworld): void {
    const p = s.player.pos;
    const zone = s.zone === "duelo" ? "mundo" : s.zone;
    const seen = new Set<number>();
    for (const a of s.combat.actors) {
      if (a.zone !== zone) continue;
      if (Math.hypot(a.pos.x - p.x, a.pos.z - p.z) > ACTOR_RANGE) continue;
      seen.add(a.id);
      const b = this.body(a);
      const def = ACTOR[a.kind];
      b.pose.stride = a.stride;
      b.pose.moving = Math.min(1, a.speed / Math.max(0.1, def.speed * 0.6));
      b.pose.attack = a.attack;
      b.pose.hurt = Math.min(1, a.hurtT * 4);
      b.pose.dead = a.state === "dead" ? Math.min(1, a.deadT / 0.7) : 0;
      b.pose.talk = 0;
      b.pose.time = this.clock + a.id;
      b.model.pose(b.pose);
      b.model.group.position.set(a.pos.x, a.pos.y, a.pos.z);
      b.model.group.rotation.y = a.yaw;
    }
    for (const [id, b] of this.actors) {
      if (seen.has(id)) continue;
      b.model.dispose();
      this.actors.delete(id);
    }
  }

  private drawFolk(s: Overworld): void {
    const p = s.player.pos;
    const out = s.zone !== "cripta";
    for (const n of npcs()) {
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      let b = this.folk.get(n.id);
      if (!out || d > NPC_RANGE) {
        if (b) b.model.group.visible = false;
        continue;
      }
      if (!b) {
        b = { model: new ActorModel(n.look), pose: { ...REST } };
        this.folk.set(n.id, b);
        this.scene.add(b.model.group);
        b.model.group.position.set(n.x, groundAt(n.x, n.z), n.z);
        b.model.group.rotation.y = n.yaw;
      }
      b.model.group.visible = true;
      this.poseNpc(b, n, s, d);
    }
  }

  private poseNpc(b: Body, n: NpcDef, s: Overworld, d: number): void {
    const p = s.player.pos;
    // de perto, vira pro besteiro; de longe, volta pro que estava fazendo
    const want = d < 7 ? yawTo(n.x, n.z, p.x, p.z) : n.yaw;
    const g = b.model.group;
    g.rotation.y += Math.atan2(Math.sin(want - g.rotation.y), Math.cos(want - g.rotation.y)) * 0.08;
    b.pose.time = this.clock + n.x;
    const talking = s.talk?.npc === n.id ? 1 : 0;
    b.pose.talk += (talking - b.pose.talk) * 0.15;
    b.model.pose(b.pose);
  }

  private drawShots(s: Overworld): void {
    let n = 0;
    const put = (pos: V3, vel: V3): void => {
      if (n >= MAX_SHOTS) return;
      this.dummy.position.set(pos.x, pos.y, pos.z);
      this.dummy.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
      this.dummy.updateMatrix();
      this.shots.setMatrixAt(n++, this.dummy.matrix);
    };
    if (s.zone !== "duelo") {
      for (const b of s.combat.shots) put(b.pos, b.vel);
      for (const a of s.combat.arrows) put(a.pos, a.vel);
    }
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
  }

  private drawBow(s: Overworld, dt: number, aiming: boolean): void {
    const bow = s.duel ? s.duel.bow : s.combat.bow;
    const reloadP = bow.loaded ? 1 : 1 - bow.reloadT / s.stats.reload; // 0 logo após o tiro → 1 armada
    const drink = s.player.drinkT > 0 ? Math.sin((1 - s.player.drinkT / T.flaskTime) * Math.PI) : 0;
    const dip = (bow.loaded ? 0 : Math.sin(reloadP * Math.PI)) + drink * 2.2;
    this.aimK += ((aiming ? 1 : 0) - this.aimK) * (1 - Math.exp(-14 * dt));
    const k = this.aimK;
    const g = this.bow.group;
    // na cintura: à direita, levemente virada pro centro. Mirando: no eixo, olhando pela canaleta.
    g.position.set(
      0.36 * (1 - k),
      -0.5 + 0.2 * k - dip * 0.09 + Math.sin(this.bob * 2) * 0.012,
      -0.98 + 0.12 * k + bow.kick * 0.13 + Math.cos(this.bob) * 0.01,
    );
    g.rotation.set(0.05 + bow.kick * 0.14 - dip * 0.2, 0.09 * (1 - k), dip * 0.22 * (1 - k));
    g.visible = !s.dead;
    this.bow.pose(reloadP, s.player.focus > 0);
  }

  /** Acende as tochas mais próximas da cripta (as outras ficam só no brilho da chama). */
  private lightCrypt(s: Overworld, on: boolean): void {
    if (!on) {
      for (const l of this.torches) l.intensity = 0;
      return;
    }
    const p = s.player.pos;
    const near = [...crypt().torches].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    this.torches.forEach((l, i) => {
      const t = near[i];
      if (!t) {
        l.intensity = 0;
        return;
      }
      l.position.set(t.x, t.y, t.z);
      l.intensity = 9 + Math.sin(this.clock * 9 + i * 2.3) * 1.2 + Math.sin(this.clock * 23 + i) * 0.6;
    });
  }

  render(s: Overworld, dt: number, aiming: boolean, fade: number, duelEvents: readonly GameEvent[]): void {
    this.clock += dt;
    const p = s.player;
    const under = s.zone === "cripta";
    const moving = p.grounded ? Math.hypot(p.vel.x, p.vel.z) : 0;
    this.bob += moving * dt * 1.5;
    this.duel.group.visible = s.duel !== null;
    if (s.duel) this.duel.update(s.duel, duelEvents, dt, this.clock);
    else this.duel.shake = 0;
    const shake = this.duel.shake * 0.12;
    const eyeY = p.pos.y + T.eyeH + Math.sin(this.bob * 2) * 0.035;
    this.camera.position.set(
      p.pos.x + Math.sin(this.clock * 61) * shake,
      eyeY + Math.sin(this.clock * 47) * shake,
      p.pos.z + Math.cos(this.clock * 53) * shake,
    );
    this.camera.rotation.set(p.pitch, p.yaw, s.dead ? 0.5 : 0);
    const fov = 72 - 26 * (aiming ? 1 : 0);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-14 * dt));
      this.camera.updateProjectionMatrix();
    }
    this.drawBow(s, dt, aiming);

    this.outdoors.visible = !under;
    this.cryptGroup.visible = under;
    const day = under ? 0 : dayK(s.hours);
    if (under) {
      // debaixo da terra: sem céu, sem sol; só a lanterna e as tochas, e o breu logo adiante
      this.sky.update(0, this.clock, this.camera.position, this.focusV.set(p.pos.x, CRYPT_Y, p.pos.z));
      for (const l of this.sky.lights()) if (l instanceof THREE.Light) l.intensity = l instanceof THREE.HemisphereLight ? 0.12 : 0;
      this.fog.color.setScalar(0);
      this.fog.near = 6;
      this.fog.far = 46;
    } else {
      this.sky.update(s.hours, this.clock, this.camera.position, this.focusV.set(p.pos.x, p.pos.y, p.pos.z));
      this.fog.color.copy(this.sky.horizon);
      this.fog.near = FOG_NEAR;
      this.fog.far = FOG_FAR;
      this.props.update(p.pos.x, p.pos.z, this.clock);
      this.water.update(this.clock);
    }
    this.lantern.intensity = under ? 7 : 6 * (1 - day);
    this.lightCrypt(s, under);

    this.drawActors(s);
    this.drawFolk(s);
    this.drawShots(s);
    this.sack.visible = s.sack !== null && !under;
    if (s.sack) this.sack.position.set(s.sack.x, groundAt(s.sack.x, s.sack.z) + 0.3, s.sack.z);

    this.obra.render(this.renderer, this.scene, this.camera, {
      hurt: Math.min(1, p.hurtT * 2.5),
      danger: !s.dead && p.hp < p.maxHp * 0.3 ? 1 : 0,
      focus: Math.min(1, p.focus),
      time: this.clock,
      fade,
    });
  }
}
