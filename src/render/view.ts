import * as THREE from "three";
import { SPACING, SPINE_N, spineRadius } from "../lib/dragon";
import type { GameEvent, State } from "../lib/game";
import { T } from "../lib/tuning";
import type { V3 } from "../lib/vec";
import { AsciiPass } from "./ascii";

const MAX_BOLTS = 64;
const MAX_FIRE = 256;
const MAX_SPARKS = 256;
const MAX_WAVES = 4;
const Z = new THREE.Vector3(0, 0, 1);

type Spark = { pos: THREE.Vector3; vel: THREE.Vector3; ttl: number; color: THREE.Color };

const set = (v: THREE.Vector3, a: V3): THREE.Vector3 => v.set(a.x, a.y, a.z);

function groundTexture(): THREE.CanvasTexture {
  const n = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  if (!g) throw new Error("sem canvas 2d pro chão");
  g.fillStyle = "#3a3a3a";
  g.fillRect(0, 0, n, n);
  // anéis e raios: dão leitura de distância e de movimento em ASCII
  g.strokeStyle = "#9a9a9a";
  g.lineWidth = 5;
  for (let r = 1; r <= 8; r++) {
    g.beginPath();
    g.arc(n / 2, n / 2, (r / 8) * (n / 2) * 0.98, 0, Math.PI * 2);
    g.stroke();
  }
  for (let a = 0; a < 16; a++) {
    const th = (a / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(n / 2 + Math.cos(th) * 60, n / 2 + Math.sin(th) * 60);
    g.lineTo(n / 2 + Math.cos(th) * n * 0.49, n / 2 + Math.sin(th) * n * 0.49);
    g.stroke();
  }
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rnd() > 0.5 ? "#666" : "#1c1c1c";
    g.fillRect(rnd() * n, rnd() * n, 5 + rnd() * 9, 5 + rnd() * 9);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Barra entre dois pontos no espaço local do pai (caixa unitária esticada em Z). */
function setBar(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, thick: number): void {
  const d = b.clone().sub(a);
  const l = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(Z, d.normalize());
  mesh.scale.set(thick, thick, l);
}

/** Desenha o estado: cena 3D → passe ASCII. Não guarda regra de jogo. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 600);
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private ascii = new AsciiPass();

  private dragonMat = new THREE.MeshLambertMaterial({ color: 0xc4c4c4, flatShading: true });
  private wingMat = new THREE.MeshLambertMaterial({ color: 0x8c8c8c, flatShading: true, side: THREE.DoubleSide });
  private eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3020 });
  private segs: THREE.Mesh[] = [];
  private head = new THREE.Group();
  private jaw: THREE.Mesh;
  private glow: THREE.Mesh;
  private wingRoot = new THREE.Object3D();
  private wingL: THREE.Mesh;
  private wingR: THREE.Mesh;

  private bolts: THREE.InstancedMesh;
  private fire: THREE.InstancedMesh;
  private sparkMesh: THREE.InstancedMesh;
  private sparks: Spark[] = [];
  private waves: THREE.Mesh[] = [];
  private dummy = new THREE.Object3D();

  private bow = new THREE.Group();
  private limbL: THREE.Mesh;
  private limbR: THREE.Mesh;
  private stringL: THREE.Mesh;
  private stringR: THREE.Mesh;
  private loadedBolt: THREE.Mesh;

  private shake = 0;
  private aimK = 0;
  private bob = 0;
  private clock = 0;
  private width = 1;
  private height = 1;
  cellH = 16;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.Fog(0x000000, 45, 150);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);

    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(30, 50, 20);
    // o dragão é visto quase sempre por baixo: luz do chão e uma lanterna na câmera
    // garantem que o que o jogador olha tem volume, não só silhueta
    const lantern = new THREE.DirectionalLight(0xffffff, 2.4);
    lantern.position.set(0.4, 0.6, 1);
    this.camera.add(lantern, lantern.target);
    lantern.target.position.set(0, 0, -1);
    this.scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x9a9a9a, 1.3));

    // chão, pilares e céu
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(T.arenaR + 12, 64),
      new THREE.MeshLambertMaterial({ map: groundTexture(), color: 0x666666 }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    const stone = new THREE.MeshLambertMaterial({ color: 0x6a6a6a, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const h = 6 + ((i * 7) % 5) * 2.2;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(3, h, 3), stone);
      pillar.position.set(Math.cos(a) * (T.arenaR + 5), h / 2, Math.sin(a) * (T.arenaR + 5));
      pillar.rotation.y = a * 3;
      this.scene.add(pillar);
    }

    const starPos: number[] = [];
    let seed = 99;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 320; i++) {
      const th = rnd() * Math.PI * 2;
      const y = rnd() * 0.95 + 0.03;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(th) * r * 400, y * 400, Math.sin(th) * r * 400);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    this.scene.add(
      new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x9a9a9a, size: 1, sizeAttenuation: false, fog: false })),
    );

    // dragão: vértebras facetadas (parecem escamas em ASCII), com espinho dorsal
    const segGeo = new THREE.IcosahedronGeometry(1, 1);
    const spikeGeo = new THREE.ConeGeometry(0.28, 1.1, 4).translate(0, 1.2, 0);
    for (let i = 1; i < SPINE_N; i++) {
      const m = new THREE.Mesh(segGeo, this.dragonMat);
      m.add(new THREE.Mesh(spikeGeo, this.dragonMat));
      this.segs.push(m);
      this.scene.add(m);
    }

    // cabeça: focinho pra +Z (lookAt aponta +Z pro alvo)
    const box = (w: number, h: number, d: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.dragonMat);
    const skull = box(1.9, 1.4, 2.2);
    skull.position.z = 0.2;
    const snout = box(1.3, 0.8, 1.8);
    snout.position.set(0, 0.05, 1.9);
    this.jaw = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 2.4).translate(0, 0, 1.2), this.dragonMat);
    this.jaw.position.set(0, -0.5, 0.3);
    this.glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshBasicMaterial({ color: 0xff9a30 }));
    this.glow.position.set(0, -0.35, 2.0);
    this.head.add(skull, snout, this.jaw, this.glow);
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.25, 1.9, 5), this.dragonMat);
      horn.position.set(sx * 0.7, 1.0, -0.9);
      horn.rotation.x = -1.1;
      const eye = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), this.eyeMat);
      eye.position.set(sx * 0.8, 0.45, 1.0);
      this.head.add(horn, eye);
    }
    this.scene.add(this.head);

    // asas: membrana em leque, a esquerda é o espelho da direita
    const wingGeo = new THREE.BufferGeometry();
    const A = [0, 0, 1.2];
    const B = [0, 0, -1.5];
    const C = [4, 0.6, 1.0];
    const D = [8.5, 0.2, -0.5];
    const E = [6.5, 0, -3];
    const F = [3.5, 0, -3.2];
    wingGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([...A, ...C, ...B, ...C, ...F, ...B, ...C, ...E, ...F, ...C, ...D, ...E], 3),
    );
    wingGeo.computeVertexNormals();
    this.wingR = new THREE.Mesh(wingGeo, this.wingMat);
    this.wingL = new THREE.Mesh(wingGeo, this.wingMat);
    this.wingL.scale.x = -1;
    this.wingRoot.add(this.wingL, this.wingR);
    this.scene.add(this.wingRoot);

    // projéteis e efeitos
    this.bolts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.1, 0.1, 2.2, 5).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_BOLTS,
    );
    this.fire = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.75, 1),
      new THREE.MeshBasicMaterial({ color: 0xff8a20, fog: false }),
      MAX_FIRE,
    );
    this.sparkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
      MAX_SPARKS,
    );
    for (const m of [this.bolts, this.fire, this.sparkMesh]) {
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
    }
    const waveGeo = new THREE.CylinderGeometry(1, 1, T.waveHeight, 64, 1, true).translate(0, T.waveHeight / 2, 0);
    const waveMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = new THREE.Mesh(waveGeo, waveMat);
      w.visible = false;
      this.waves.push(w);
      this.scene.add(w);
    }

    // a besta, presa à câmera (-Z é pra frente)
    const gray = (v: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), fog: false });
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.7), gray(0.1));
    const limbMat = gray(0.22);
    this.limbR = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.05).translate(0.17, 0, 0), limbMat);
    this.limbL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.05).translate(-0.17, 0, 0), limbMat);
    this.limbR.position.set(0, 0.02, -0.33);
    this.limbL.position.set(0, 0.02, -0.33);
    const stringMat = gray(0.6);
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.stringL = new THREE.Mesh(unit, stringMat);
    this.stringR = new THREE.Mesh(unit, stringMat);
    this.loadedBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 5).rotateX(Math.PI / 2), gray(0.8));
    this.loadedBolt.position.set(0, 0.062, -0.2);
    this.bow.add(stock, this.limbL, this.limbR, this.stringL, this.stringR, this.loadedBolt);
    this.camera.add(this.bow);

    this.resize();
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    this.width = canvas.clientWidth || window.innerWidth;
    this.height = canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(this.width, this.height, false);
    this.ascii.setSize(this.width, this.height, this.cellH);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  setCell(cellH: number): void {
    this.cellH = Math.min(32, Math.max(8, cellH));
    this.resize();
  }

  /** Ponto do mundo → px de CSS na tela (null se atrás da câmera). */
  project(p: V3): { x: number; y: number } | null {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height };
  }

  private burst(pos: V3, n: number, color: number, speed: number): void {
    for (let i = 0; i < n && this.sparks.length < MAX_SPARKS; i++) {
      const dir = new THREE.Vector3().randomDirection();
      dir.y = Math.abs(dir.y);
      this.sparks.push({
        pos: new THREE.Vector3(pos.x, pos.y, pos.z),
        vel: dir.multiplyScalar(speed * (0.4 + Math.random() * 0.6)),
        ttl: 0.35 + Math.random() * 0.35,
        color: new THREE.Color(color),
      });
    }
  }

  private react(events: GameEvent[]): void {
    for (const e of events) {
      if (e.type === "hit") this.burst(e.pos, e.crit ? 22 : 10, e.crit ? 0xffe060 : 0xffffff, e.crit ? 16 : 10);
      else if (e.type === "hurt") this.shake = Math.max(this.shake, 0.5);
      else if (e.type === "slam") {
        this.shake = Math.max(this.shake, 1);
        this.burst(e.pos, 30, 0xffb060, 14);
      } else if (e.type === "roar" || e.type === "enrage") this.shake = Math.max(this.shake, 0.35);
    }
  }

  render(s: State, events: GameEvent[], dt: number, aiming: boolean): void {
    this.clock += dt;
    this.react(events);
    const p = s.player;
    const d = s.dragon;

    // câmera
    this.aimK += ((aiming ? 1 : 0) - this.aimK) * (1 - Math.exp(-14 * dt));
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const moving = p.grounded ? Math.hypot(p.vel.x, p.vel.z) : 0;
    this.bob += moving * dt * 1.6;
    const deadDrop = s.status === "lost" ? 1.2 : 0;
    this.camera.position.set(
      p.pos.x + (Math.random() - 0.5) * this.shake * 0.25,
      p.pos.y + T.eyeH - deadDrop + Math.sin(this.bob * 2) * 0.03 + (Math.random() - 0.5) * this.shake * 0.25,
      p.pos.z,
    );
    this.camera.rotation.set(p.pitch, p.yaw, (Math.random() - 0.5) * this.shake * 0.06 + (deadDrop ? 0.5 : 0));
    const fov = 75 - 27 * this.aimK + (p.dashT > 0 ? 6 : 0);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-18 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.drawBow(s);
    this.drawDragon(s);

    // virotes
    let n = 0;
    for (const b of s.bolts) {
      if (n >= MAX_BOLTS) break;
      set(this.dummy.position, b.pos);
      this.dummy.scale.setScalar(1);
      this.dummy.lookAt(b.pos.x + b.vel.x, b.pos.y + b.vel.y, b.pos.z + b.vel.z);
      this.dummy.updateMatrix();
      this.bolts.setMatrixAt(n++, this.dummy.matrix);
    }
    this.bolts.count = n;
    this.bolts.instanceMatrix.needsUpdate = true;

    // fogo
    n = 0;
    this.dummy.rotation.set(0, 0, 0);
    for (const f of s.fireballs) {
      if (n >= MAX_FIRE) break;
      set(this.dummy.position, f.pos);
      this.dummy.scale.setScalar(0.85 + 0.3 * Math.sin(this.clock * 30 + n * 1.7));
      this.dummy.updateMatrix();
      this.fire.setMatrixAt(n++, this.dummy.matrix);
    }
    this.fire.count = n;
    this.fire.instanceMatrix.needsUpdate = true;

    // faíscas (só visuais, vivem aqui)
    n = 0;
    this.sparks = this.sparks.filter((k) => (k.ttl -= dt) > 0);
    for (const k of this.sparks) {
      k.vel.y -= 18 * dt;
      k.pos.addScaledVector(k.vel, dt);
      this.dummy.position.copy(k.pos);
      this.dummy.scale.setScalar(Math.min(1, k.ttl * 3));
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(n, this.dummy.matrix);
      this.sparkMesh.setColorAt(n++, k.color);
    }
    this.sparkMesh.count = n;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;

    // ondas de choque
    this.waves.forEach((w, i) => {
      const sw = s.waves[i];
      w.visible = !!sw;
      if (sw) {
        w.position.set(sw.x, 0, sw.z);
        w.scale.set(Math.max(0.01, sw.r), 1, Math.max(0.01, sw.r));
      }
    });

    this.dragonMat.emissive.setScalar(Math.min(1, d.flash * 8));
    this.dragonMat.color.set(d.enraged ? 0xd9a48c : 0xc4c4c4);
    this.eyeMat.color.set(d.mode === "dead" ? 0x222222 : d.enraged ? 0xff6a30 : 0xff3020);

    this.ascii.render(this.renderer, this.scene, this.camera, Math.min(1, p.hurtT * 2.5));
  }

  private drawDragon(s: State): void {
    const d = s.dragon;
    const dead = d.mode === "dead";
    const h = d.spine[0];
    set(this.head.position, h);
    this.head.lookAt(h.x + d.face.x, h.y + d.face.y, h.z + d.face.z);
    this.jaw.rotation.x = d.mouth * 0.7;
    const breathing = d.mode === "breath" || d.mode === "breathTell";
    this.glow.visible = breathing;
    this.glow.scale.setScalar(d.mouth * (0.8 + 0.4 * Math.sin(this.clock * 40)));

    for (let i = 1; i < SPINE_N; i++) {
      const m = this.segs[i - 1];
      const r = spineRadius(i);
      set(m.position, d.spine[i]);
      m.lookAt(d.spine[i - 1].x, d.spine[i - 1].y, d.spine[i - 1].z);
      m.scale.set(r, r * 0.9, SPACING * 0.8);
    }

    set(this.wingRoot.position, d.spine[4]);
    this.wingRoot.lookAt(d.spine[3].x, d.spine[3].y, d.spine[3].z);
    const landed = d.mode === "slamLanded";
    const rate = d.mode === "swoop" ? 0 : landed ? 2.5 : 7;
    const flap = dead ? -1.25 : d.mode === "swoop" ? 0.35 : Math.sin(this.clock * rate) * 0.55 + 0.15;
    this.wingR.rotation.z = flap;
    this.wingL.rotation.z = -flap;
  }

  private drawBow(s: State): void {
    const b = s.bow;
    const reloadP = b.loaded ? 1 : 1 - b.reloadT / T.reload; // 0 logo após o tiro → 1 armada
    const dip = b.loaded ? 0 : Math.sin(reloadP * Math.PI);
    const k = this.aimK;
    this.bow.position.set(
      0.26 * (1 - k),
      -0.24 + 0.09 * k - dip * 0.1 + Math.sin(this.bob * 2) * 0.008,
      -0.55 + b.kick * 0.09 + Math.cos(this.bob) * 0.006,
    );
    this.bow.rotation.set(b.kick * 0.12 - dip * 0.25, 0, dip * 0.3 * (1 - k));

    const bend = 0.15 + 0.3 * reloadP;
    this.limbR.rotation.y = -bend;
    this.limbL.rotation.y = bend;
    const tipX = 0.34 * Math.cos(bend);
    const tipZ = -0.33 + 0.34 * Math.sin(bend);
    const nut = new THREE.Vector3(0, 0.02, tipZ + (0.06 - tipZ) * reloadP);
    setBar(this.stringR, new THREE.Vector3(tipX, 0.02, tipZ), nut, 0.014);
    setBar(this.stringL, new THREE.Vector3(-tipX, 0.02, tipZ), nut, 0.014);
    this.loadedBolt.visible = reloadP > 0.75;
  }
}
