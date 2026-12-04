import * as THREE from "three";
import { dayK } from "../lib/daylight";
import type { Overworld } from "../lib/overworld";
import { T } from "../lib/tuning";
import type { V3 } from "../lib/vec";
import { world } from "../lib/world/world";
import { Crossbow } from "./crossbow";
import { NO_OUTLINE_LAYER, ObraPass, PALETTES, SILHOUETTE_LAYER, type Palette } from "./obra";
import { PropField } from "./world/propField";
import { buildSites } from "./world/siteMeshes";
import { Sky } from "./world/sky";
import { buildFarTerrain, buildTerrain, detailTexture } from "./world/terrainMesh";
import { Water } from "./world/water";

/** Desenha o mundo aberto: relevo, mato, construções, água, céu → filtro Obra Dinn. */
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
  private clock = 0;
  private bob = 0;
  private width = 1;
  private height = 1;
  cellH = 11;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap; // sombra dura: casa com o 1 bit
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.fog = new THREE.Fog(0x000000, 110, 520);
    this.camera.rotation.order = "YXZ";
    this.camera.layers.enable(NO_OUTLINE_LAYER);
    this.camera.layers.enable(SILHOUETTE_LAYER);
    this.scene.add(this.camera);

    const w = world();
    const detail = detailTexture();
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    const ground = new THREE.Mesh(buildTerrain(), new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
    ground.receiveShadow = true;
    ground.castShadow = true;
    const far = new THREE.Mesh(buildFarTerrain(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    far.receiveShadow = false;
    this.props = new PropField(w);
    this.scene.add(ground, far, this.props.group, buildSites(w.sites), this.water.group, this.sky.group, ...this.sky.lights());

    this.bow.group.scale.setScalar(0.85);
    // a besta tem luz própria: no 1 bit, só com o sol ela vira um borrão preto na mão
    const lit = new Set<THREE.Material>();
    this.bow.group.traverse((o) => {
      o.layers.set(SILHOUETTE_LAYER);
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshLambertMaterial && !lit.has(m)) {
        lit.add(m);
        // em cinza (latão saturado viraria acento) e com luz própria
        const hsl = { h: 0, s: 0, l: 0 };
        m.color.getHSL(hsl);
        m.color.setScalar(hsl.l);
        m.emissive.setScalar(hsl.l * 0.3);
      }
    });
    this.camera.add(this.bow.group, this.lantern);
    this.lantern.position.set(0.3, 0.2, -0.2);
    this.resize();
  }

  get palette(): Palette {
    return PALETTES[this.obra.palette];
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
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(this.width, this.height, false);
    this.obra.setSize(this.width, this.height, this.cellH);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  project(p: V3): { x: number; y: number } | null {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
  }

  render(s: Overworld, dt: number, aiming: boolean, fade: number): void {
    this.clock += dt;
    const p = s.player;
    const moving = p.grounded ? Math.hypot(p.vel.x, p.vel.z) : 0;
    this.bob += moving * dt * 1.5;
    const eyeY = p.pos.y + T.eyeH + Math.sin(this.bob * 2) * 0.035;
    this.camera.position.set(p.pos.x, eyeY, p.pos.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0);
    const fov = 72 - 26 * (aiming ? 1 : 0);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-14 * dt));
      this.camera.updateProjectionMatrix();
    }
    this.bow.group.position.set(0.36, -0.5 + Math.sin(this.bob * 2) * 0.012, -0.98 + Math.cos(this.bob) * 0.01);
    this.bow.group.rotation.set(0.05, 0.09, 0);
    this.bow.pose(1, false);

    const day = dayK(s.hours);
    this.sky.update(s.hours, this.clock, this.camera.position, new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z));
    (this.scene.fog as THREE.Fog).color.copy(this.sky.horizon);
    this.lantern.intensity = 6 * (1 - day);
    this.props.update(p.pos.x, p.pos.z, this.clock);
    this.water.update(this.clock);

    this.obra.render(this.renderer, this.scene, this.camera, {
      hurt: Math.min(1, p.hurtT * 2.5),
      danger: p.hp < p.maxHp * 0.3 ? 1 : 0,
      focus: 0,
      time: this.clock,
      fade,
    });
  }
}
