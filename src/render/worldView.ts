import * as THREE from "three";
import { dayK, groundLift } from "../lib/daylight";
import type { GameEvent } from "../lib/game";
import { yawTo } from "../lib/hud";
import { isNight, summit, type Overworld } from "../lib/overworld";
import { ACTOR, FLANK_BODY, flankTurn, type Actor } from "../lib/rpg/actors";
import { npcs, type NpcDef } from "../lib/rpg/story";
import { T } from "../lib/tuning";
import type { V3 } from "../lib/vec";
import { crypt, CRYPT_Y } from "../lib/world/crypt";
import { finds } from "../lib/world/finds";
import { groundAt } from "../lib/world/field";
import { place } from "../lib/world/layout";
import { MINOR_PIECE, minors } from "../lib/world/minor";
import { WAYMARKS } from "../lib/world/sites";
import { pathField } from "../lib/world/trails";
import { world } from "../lib/world/world";
import { ActorModel, REST, WOLF_HEAD_TURN, wolfDrawScale, wolfWide, type Pose } from "./actorModels";
import { Crossbow } from "./crossbow";
import { DuelLayer } from "./duelLayer";
import { GROUND_GEO_MATERIAL, HOSTILE_GEO_MATERIAL, markGroundColor, NO_OUTLINE_LAYER, ObraPass, PALETTES, SILHOUETTE_LAYER, type Palette } from "./obra";
import { newShadowInput, ShadowGate } from "./shadowGate";
import { buildCrypt } from "./world/cryptMesh";
import { PropField } from "./world/propField";
import { FindSigns } from "./world/findSigns";
import { Beacons } from "./world/beacons";
import { PeakRingMesh } from "./world/peakRing";
import { peakRing } from "../lib/world/peakRing";
import { MataMeshes } from "./world/matas";
import { SceneryMeshes } from "./world/scenery";
import { buildSites, farGlowMaterial, GLOW_COLOR, RUNE_GLOW, setGlowDay } from "./world/siteMeshes";
import { Sky } from "./world/sky";
import { buildFarTerrain, detailTexture, TerrainLod } from "./world/terrainMesh";
import { Water } from "./world/water";

const ACTOR_RANGE = 150; // além disso o bicho nem ganha modelo
const NPC_RANGE = 130;
const MAX_SHOTS = 96;
const TORCHES = 4; // luzes de tocha acesas ao mesmo tempo (as mais próximas)
const FOG_NEAR = 25;
const FOG_FAR = 300;
/** Acima desta altura (m) a névoa recua `FOG_HIGH_GAIN` metros por metro subido. */
const FOG_HIGH_FROM = 35;
const FOG_HIGH_GAIN = 9;
/** Quanto o olho em acento do lobo encolhe com sol alto (0 = igual à noite). */
export /** Até onde (m) um miúdo ou marco liga o aro de figura. */
const CUT_RANGE = 40;
/** Menir do cume (5 a 8 m de altura): o aro dele ainda tem uma célula a esta distância. */
const RING_CUT_RANGE = 90;
const EYE_DAY_SHRINK = 0.65;
/** O encolhimento de dia vale inteiro até `NEAR` metros e some em `FAR`. */
/** Entre estas distâncias (m) os olhos do lobo deixam de seguir a cabeça e passam a encarar a câmera. */
const EYE_FACE = { near: 10, far: 18 } as const;
const EYE_SHRINK_NEAR = 8;
const EYE_SHRINK_FAR = 18;
/** Até aqui o fogo do farol tem o tamanho real; além, cresce junto com a distância (~4 células na tela). */
const BEACON_FULL = 28;
const MAX_BLOBS = 64; // sombras-disco de gente e bicho num quadro
const RESIZE_MS = 120; // o redimensionar espera o ritmo da janela assentar

const noShadow = (o: THREE.Object3D): void => {
  o.castShadow = false;
};

/** `seen`: número do quadro em que o bicho foi visto (quem ficou pra trás perde o modelo). */
type Body = { model: ActorModel; pose: Pose; seen: number };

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
  private runes: THREE.Object3D[] = [];
  private beacons: THREE.Mesh[] = [];
  private signs: FindSigns;
  /** Faróis de mata (árvore morta, totem, fogo de caçador): um por mancha de mata densa, mais altos que a copa. */
  private forestBeacons = new Beacons(WAYMARKS);
  /** Cenário alto de campo aberto (cruzeiro, forca, moinho): silhueta que se lê a 70–100 m, com um miúdo no pé. */
  private scenery = new SceneryMeshes();
  private matas = new MataMeshes();
  /** A borda do cume: o círculo de menires em volta da arena do dragão, com o portal onde a trilha chega. */
  private peakRing = new PeakRingMesh();
  private duel = new DuelLayer();
  private actors = new Map<number, Body>();
  private folk = new Map<string, Body>();
  private frameNo = 0;
  private skyLights = this.sky.lights();
  private terrain: TerrainLod | null = null;
  /** o quanto é dia no último quadro desenhado (0 noite e cripta, 1 sol alto) */
  private dayNow = 1;
  /** Quando o mapa de sombra do sol se refaz (ver shadowGate.ts). */
  private shadowGate = new ShadowGate();
  private shadowIn = newShadowInput();
  /** Sobe quando entra ou sai algo que projeta sombra (bicho, saco, zona, duelo). */
  private shadowEpoch = 0;
  private lastZone = "";
  private lastDuel = false;
  private lastSack = false;
  /** Há bicho se mexendo dentro do alcance do mapa de sombra neste quadro. */
  private scratch = new THREE.Vector3();
  private slam = new THREE.Group();
  private slamFill = new THREE.Mesh();
  private figures = false;
  /** miúdos e marcos (classe de figura no filtro): com um deles à vista, o aro liga */
  private readonly cuts: readonly { x: number; y: number; z: number; h: number; range: number }[];
  // gente e bicho não entram no mapa de sombra (quem se mexe o refazia 4× por segundo): cada um tem um disco no chão
  private blobs: THREE.InstancedMesh;
  private blobN = 0;
  private blobM = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private projM = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  private foeD = Infinity;
  private foeX = 0;
  private foeZ = 0;
  private hurtFrom: number | null = null;
  private lastHurtT = 0;
  private setHostile = (o: THREE.Object3D): void => {
    if ((o as THREE.Mesh).isMesh && o.userData.geoMaterial) o.userData.geoMaterial = HOSTILE_GEO_MATERIAL;
  };
  // as tochas mais próximas (rascunho: nada de ordenar cópia da lista por quadro)
  private torchDist = new Float64Array(TORCHES);
  private torchPick = new Int32Array(TORCHES);
  private sized = false;
  private sizeW = 0;
  private sizeH = 0;
  private sizeRatio = 0;
  private sizeCell = 0;
  private resizeTimer = 0;
  private dprQuery: MediaQueryList | null = null;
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
    this.terrain = new TerrainLod(markGroundColor(new THREE.MeshLambertMaterial({ vertexColors: true, map: detail })));
    const ground = this.terrain.group;
    // o relevo tem classe própria no passe de geometria: é ele que leva hachura na sombra
    ground.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.userData.geoMaterial = GROUND_GEO_MATERIAL;
    });
    const far = new THREE.Mesh(buildFarTerrain(), markGroundColor(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
    far.receiveShadow = false;
    far.userData.geoMaterial = GROUND_GEO_MATERIAL;
    this.props = new PropField(w);
    const sites = buildSites(w.sites);
    // (os menires do cume são recorte grande: sem entrar aqui só ganhavam aro durante o duelo, e o portal contra a
    // serra em tinta era um bloco preto sem vão)
    const ring = peakRing();
    this.cuts = [
      ...w.sites.filter((t) => t.cut).map((t) => ({ x: t.x, y: t.y, z: t.z, h: t.h, range: CUT_RANGE })),
      // base e altura de cada pedra no chão DELA: o portal e os marcos baixos ficam abaixo do chão do cume (`h` negativo)
      ...ring.stones.map((t) => ({ x: t.x, y: t.ground, z: t.z, h: t.rise, range: RING_CUT_RANGE })),
    ];
    for (const o of sites.children) if (o.name === RUNE_GLOW) this.runes.push(o);
    // o fogo de cada farol: um lume que cresce com a distância pra nunca caber em menos de umas células
    // (de longe a chama de verdade tem um pixel e perde o acento na média)
    const beaconMat = farGlowMaterial("tower");
    const beaconGeo = new THREE.OctahedronGeometry(0.8);
    for (const st of w.sites) {
      if (st.kind !== "beacon") continue;
      const fire = new THREE.Mesh(beaconGeo, beaconMat);
      fire.position.set(st.x, st.y + st.h + 0.5, st.z);
      fire.layers.set(NO_OUTLINE_LAYER);
      this.beacons.push(fire);
      sites.add(fire);
    }
    this.signs = new FindSigns(
      finds(),
      w.sites,
      WAYMARKS,
      minors().map((m) => ({ id: m.id, kind: m.kind, x: m.x, z: m.z, top: MINOR_PIECE[m.kind].h })),
    ); // sinal de longe de cada achado (fumaça, mastros, cruz...)
    this.outdoors.add(ground, far, this.props.group, sites, this.signs.group, this.forestBeacons.group, this.scenery.group, this.matas.group, this.peakRing.group, this.water.group, this.sky.group);
    this.scene.add(this.outdoors, ...this.sky.lights());

    // a cripta: 400 m abaixo do vale, só aparece quando se está nela
    const cg = buildCrypt();
    const stone = new THREE.Mesh(cg.solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
    stone.receiveShadow = true;
    const flames = new THREE.Mesh(cg.glow, new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false }));
    flames.layers.set(NO_OUTLINE_LAYER);
    this.cryptGroup.add(stone, flames);
    // as tochas moram na cripta: fora dela o grupo some e o three não conta essas luzes nos shaders de fora
    for (let i = 0; i < TORCHES; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 15, 1.4);
      this.torches.push(l);
      this.cryptGroup.add(l);
    }
    this.cryptGroup.visible = false;
    this.scene.add(this.cryptGroup);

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
    this.shots.visible = false;
    this.scene.add(this.shots);

    // o saco de ouro que fica onde o besteiro caiu
    this.sack = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.42, 0).scale(1, 0.8, 1),
      new THREE.MeshLambertMaterial({ color: 0xc8c8c8, flatShading: true }),
    );
    this.sack.castShadow = true;
    // anel do esmagão: borda no raio do golpe e um disco que cresce com o preparo (raio 1; a escala dá o tamanho)
    const slamMat = new THREE.MeshBasicMaterial({ color: GLOW_COLOR, fog: false, side: THREE.DoubleSide });
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 40), slamMat);
    this.slamFill.geometry = new THREE.RingGeometry(0.86, 1, 40);
    this.slamFill.material = slamMat;
    for (const m of [rim, this.slamFill]) {
      m.rotation.x = -Math.PI / 2;
      m.layers.set(NO_OUTLINE_LAYER);
    }
    this.blobs = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x151515, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      MAX_BLOBS,
    );
    this.blobs.layers.set(NO_OUTLINE_LAYER);
    this.blobs.frustumCulled = false;
    this.blobs.count = 0;
    this.scene.add(this.blobs);
    // as matrizes de mundo se atualizam uma vez por quadro, em `render` (o three faria de novo em cada passe)
    this.scene.matrixWorldAutoUpdate = false;
    this.slam.add(rim, this.slamFill);
    this.slam.visible = false;
    this.scene.add(this.slam);
    this.sack.visible = false;
    this.scene.add(this.sack);

    this.bow.group.scale.setScalar(0.5); // menor e mais baixa: a besta não pode tomar o terço de baixo da tela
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
    this.obra.silhouetteRoot = this.bow.group;
    // a trilha pisada é desenhada no filtro, a partir do campo de distância (o tom do chão não muda)
    const tf = pathField();
    // dois canais: distância ao eixo e a marca de estrada (ver ROAD_BAND no filtro)
    const trailRg = new Uint8Array(tf.n * tf.n * 2);
    for (let k = 0; k < tf.n * tf.n; k++) {
      trailRg[k * 2] = tf.data[k];
      trailRg[k * 2 + 1] = tf.road[k];
    }
    const trailTex = new THREE.DataTexture(trailRg, tf.n, tf.n, THREE.RGFormat, THREE.UnsignedByteType);
    trailTex.minFilter = THREE.LinearFilter;
    trailTex.magFilter = THREE.LinearFilter;
    trailTex.needsUpdate = true;
    this.obra.setTrail(trailTex, tf);
    this.resize();
    this.watchDpr();
    this.precompileCrypt(stone, flames);
  }

  /**
   * Com as tochas no grupo da cripta, os shaders dela têm mais luzes de ponto que os de fora. Compila-os agora
   * (com o grupo ligado por um instante, pras luzes contarem) pra a primeira descida não travar.
   */
  private precompileCrypt(...parts: THREE.Object3D[]): void {
    this.cryptGroup.visible = true;
    // isca: um morto (o material dos atores) e a besta, que também mudam de programa com as tochas
    const bait = new ActorModel("morto");
    for (const m of [...parts, bait.group, this.bow.group]) {
      this.obra.precompile(this.renderer, m, this.camera, this.scene).catch((e: unknown) => console.error("precompile da cripta", e));
    }
    bait.dispose();
    this.cryptGroup.visible = false;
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
    this.applySize();
  }

  /** Pixel ratio muda ao arrastar a janela entre telas ou dar zoom: reavalia o tamanho quando mudar. */
  private watchDpr(): void {
    this.dprQuery?.removeEventListener("change", this.onDpr);
    this.dprQuery = null;
    if (typeof window.matchMedia !== "function") return;
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprQuery.addEventListener("change", this.onDpr);
  }

  private onDpr = (): void => {
    this.watchDpr();
    this.resize();
  };

  /** Chamado a cada evento de resize: a proporção da câmera acompanha na hora, os alvos só quando a janela assenta. */
  resize(): void {
    this.measure();
    if (!this.sized) {
      this.applySize();
      return;
    }
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => this.applySize(), RESIZE_MS);
  }

  private measure(): void {
    const canvas = this.renderer.domElement;
    this.width = canvas.clientWidth || window.innerWidth;
    this.height = canvas.clientHeight || window.innerHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Refaz o canvas e os quatro alvos do filtro, só se tamanho, pixel ratio ou célula mudaram. */
  private applySize(): void {
    window.clearTimeout(this.resizeTimer);
    this.measure();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (this.sized && this.width === this.sizeW && this.height === this.sizeH && ratio === this.sizeRatio && this.cellH === this.sizeCell) return;
    this.sized = true;
    this.sizeW = this.width;
    this.sizeH = this.height;
    this.sizeRatio = ratio;
    this.sizeCell = this.cellH;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.obra.setSize(this.width, this.height, this.cellH, ratio);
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
      b = { model: new ActorModel(a.kind), pose: { ...REST }, seen: this.frameNo };
      b.model.group.traverse(noShadow);
      // todo inimigo é figura hostil no passe de geometria, o tempo todo: de noite o filtro o faz tinta com contorno
      // em papel a qualquer distância (só enquanto armava o golpe, o lobo de perto era uma laje de papel ao luar)
      b.model.group.traverse(this.setHostile);
      this.actors.set(a.id, b);
      this.scene.add(b.model.group);
    }
    return b;
  }

  /** Sombra-disco aos pés de uma figura (só de dia e fora da cripta: `render` decide se a camada aparece). */
  private blob(x: number, y: number, z: number, r: number): void {
    if (this.blobN >= MAX_BLOBS) return;
    this.blobs.setMatrixAt(this.blobN++, this.blobM.makeScale(r, 1, r).setPosition(x, y + 0.05, z));
  }

  /** A esfera toca o que a câmera vê? */
  /** Há miúdo ou marco à vista a menos de `CUT_RANGE` metros? (além disso o aro não chega a uma célula) */
  private cutNear(): boolean {
    const c = this.camera.position;
    for (const t of this.cuts) {
      const dx = t.x - c.x;
      const dz = t.z - c.z;
      if (dx * dx + dz * dz < t.range * t.range && this.inView(t.x, t.y + t.h * 0.5, t.z, t.h)) return true;
    }
    return false;
  }

  private inView(x: number, y: number, z: number, r: number): boolean {
    this.sphere.center.set(x, y, z);
    this.sphere.radius = r;
    return this.frustum.intersectsSphere(this.sphere);
  }

  /** Onde um ponto do mundo cai na tela, em pixels CSS. `false` se está atrás da câmera ou fora do quadro. */
  screenOf(x: number, y: number, z: number, out: { x: number; y: number }): boolean {
    const v = this.scratch.set(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return false;
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (0.5 - v.y * 0.5) * this.height;
    return true;
  }

  private drawActors(s: Overworld): void {
    const p = s.player.pos;
    const zone = s.zone === "duelo" ? "mundo" : s.zone;
    const frame = ++this.frameNo;
    let seen = 0;
    this.foeD = Infinity;
    this.slam.visible = false;
    for (const a of s.combat.actors) {
      if (a.zone !== zone) continue;
      const d = Math.hypot(a.pos.x - p.x, a.pos.z - p.z);
      if (d > ACTOR_RANGE) continue;
      seen++;
      const b = this.body(a);
      b.seen = frame;
      const def = ACTOR[a.kind];
      const engaged = a.state !== "idle" && a.state !== "wander" && a.state !== "dead" && !a.returning;
      // o acento tem um dono só: o golpe armado (preparo, bote, mira do arqueiro), e é um ponto (olho, ponta da arma)
      b.pose.armed = a.state === "windup" || a.state === "strike" || a.state === "aim" ? 1 : 0;
      // o esmagão do guardião: anel no chão que fecha até o golpe cair
      if (a.blow === "esmagao" && a.state === "windup") {
        this.slam.visible = true;
        this.slam.position.set(a.pos.x, a.pos.y + 0.06, a.pos.z);
        this.slam.scale.setScalar(a.blowR);
        this.slamFill.scale.setScalar(Math.max(0.05, a.attack));
      }
      if (engaged && d < this.foeD) {
        this.foeD = d;
        this.foeX = a.pos.x;
        this.foeZ = a.pos.z;
      }
      const drawn = a.kind === "lobo" ? wolfDrawScale(d) : 1;
      b.model.group.scale.setScalar(drawn);
      // (de longe o corpo do lobo alarga de lado, no eixo dele: ver WOLF_WIDE; a distância aqui é a de verdade)
      b.pose.wide = a.kind === "lobo" ? wolfWide(d) : 1;
      this.blob(a.pos.x, a.pos.y, a.pos.z, def.radius * 1.25 * drawn);
      // o aro só custa quando há figura no quadro
      if (this.inView(a.pos.x, a.pos.y + def.height * drawn * 0.5, a.pos.z, def.height * drawn)) this.figures = true;
      b.pose.stride = a.stride;
      b.pose.moving = Math.min(1, a.speed / Math.max(0.1, def.speed * 0.6));
      b.pose.attack = a.attack;
      b.pose.hurt = Math.min(1, a.hurtT * 4);
      b.pose.dead = a.state === "dead" ? Math.min(1, a.deadT / 0.7) : 0;
      b.pose.talk = 0;
      // os olhos em acento do lobo crescem com a distância, mas só de noite por inteiro: de dia, olho
      // do tamanho de uma letra e meia era placa vermelha num bicho de tinta (o acento é do que brilha)
      // de perto e de dia o olho encolhe (senão a brasa cobre a cabeça); de longe volta ao tamanho cheio, porque
      // ali o corpo é um bloco de 2 linhas e o par de olhos é o que diz "bicho". O grupo já vem escalado: desconta
      const far = Math.min(1, Math.max(0, (d - EYE_SHRINK_NEAR) / (EYE_SHRINK_FAR - EYE_SHRINK_NEAR)));
      b.pose.dist = (d * (1 - EYE_DAY_SHRINK * this.dayNow * (1 - far))) / drawn;
      // o lobo que espreita mostra o flanco (corpo girado) e encara com a cabeça; some no bote
      const stalk = a.kind === "lobo" && a.state === "chase" ? -FLANK_BODY * flankTurn(a, d) : 0;
      const gaze = engaged ? Math.atan2(Math.sin(yawTo(a.pos.x, a.pos.z, p.x, p.z) - a.yaw), Math.cos(yawTo(a.pos.x, a.pos.z, p.x, p.z) - a.yaw)) : 0;
      b.pose.flank += (stalk - b.pose.flank) * 0.2;
      b.pose.look += (gaze - b.pose.look) * 0.3;
      // de longe os olhos do lobo encaram quem olha, pra onde quer que o corpo aponte
      if (a.kind === "lobo") {
        // o rumo real da cabeça: corpo girado pelo flanco, e o pescoço vira o que falta até o teto dele
        const head = Math.max(-WOLF_HEAD_TURN, Math.min(WOLF_HEAD_TURN, b.pose.look - b.pose.flank));
        const toP = yawTo(a.pos.x, a.pos.z, p.x, p.z) - a.yaw - b.pose.flank - head;
        const k = Math.min(1, Math.max(0, (d - EYE_FACE.near) / (EYE_FACE.far - EYE_FACE.near)));
        b.pose.eyeTurn = Math.atan2(Math.sin(toP), Math.cos(toP)) * k;
      }
      b.pose.time = this.clock + a.id;
      b.model.pose(b.pose);
      b.model.group.position.set(a.pos.x, a.pos.y, a.pos.z);
      b.model.group.rotation.y = a.yaw;
    }
    if (seen === this.actors.size) return;
    for (const [id, b] of this.actors) {
      if (b.seen === frame) continue;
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
        b = { model: new ActorModel(n.look), pose: { ...REST }, seen: 0 };
        b.model.group.traverse(noShadow);
        this.folk.set(n.id, b);
        this.scene.add(b.model.group);
        b.model.group.position.set(n.x, groundAt(n.x, n.z), n.z);
        b.model.group.rotation.y = n.yaw;
      }
      b.model.group.visible = true;
      const gy = b.model.group.position.y;
      this.blob(n.x, gy, n.z, 0.6);
      if (this.inView(n.x, gy + 1, n.z, 2)) this.figures = true;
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

  private putShot(n: number, pos: V3, vel: V3): number {
    if (n >= MAX_SHOTS) return n;
    this.dummy.position.set(pos.x, pos.y, pos.z);
    this.dummy.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    this.dummy.updateMatrix();
    this.shots.setMatrixAt(n, this.dummy.matrix);
    return n + 1;
  }

  private drawShots(s: Overworld): void {
    let n = 0;
    if (s.zone !== "duelo") {
      for (const b of s.combat.shots) n = this.putShot(n, b.pos, b.vel);
      for (const a of s.combat.arrows) n = this.putShot(n, a.pos, a.vel);
    }
    this.shots.count = n;
    this.shots.visible = n > 0; // sem virote no ar, nem entra na fila de desenho
    this.shots.instanceMatrix.needsUpdate = n > 0;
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
      0.4 * (1 - k),
      -0.55 + 0.25 * k - dip * 0.09 + Math.sin(this.bob * 2) * 0.012,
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
    const all = crypt().torches;
    const dist = this.torchDist;
    const pick = this.torchPick;
    let n = 0;
    // as TORCHES mais perto, por inserção numa lista curta e ordenada (sem copiar e ordenar a lista toda)
    for (let k = 0; k < all.length; k++) {
      const dx = all[k].x - p.x;
      const dz = all[k].z - p.z;
      const d = dx * dx + dz * dz;
      if (n === TORCHES && d >= dist[n - 1]) continue;
      let i = n < TORCHES ? n++ : n - 1;
      while (i > 0 && dist[i - 1] > d) {
        dist[i] = dist[i - 1];
        pick[i] = pick[i - 1];
        i--;
      }
      dist[i] = d;
      pick[i] = k;
    }
    for (let i = 0; i < this.torches.length; i++) {
      const l = this.torches[i];
      if (i >= n) {
        l.intensity = 0;
        continue;
      }
      const t = all[pick[i]];
      l.position.set(t.x, t.y, t.z);
      l.intensity = 9 + Math.sin(this.clock * 9 + i * 2.3) * 1.2 + Math.sin(this.clock * 23 + i) * 0.6;
    }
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
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.projM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    this.drawBow(s, dt, aiming);

    this.outdoors.visible = !under;
    this.cryptGroup.visible = under;
    const day = under ? 0 : dayK(s.hours);
    this.dayNow = day;
    if (under) {
      // debaixo da terra: sem céu, sem sol; só a lanterna e as tochas, e o breu logo adiante
      this.sky.update(0, this.clock, this.camera.position, this.focusV.set(p.pos.x, CRYPT_Y, p.pos.z));
      for (const l of this.skyLights) if (l instanceof THREE.Light) l.intensity = l instanceof THREE.HemisphereLight ? 0.12 : 0;
      this.fog.color.setScalar(0);
      this.fog.near = 6;
      this.fog.far = 46;
    } else {
      this.sky.update(s.hours, this.clock, this.camera.position, this.focusV.set(p.pos.x, p.pos.y, p.pos.z));
      this.fog.color.copy(this.sky.horizon);
      // do alto a névoa recua: do cume tem de dar pra ver o vale (mata em mancha escura, lago, estrada)
      const high = Math.max(0, this.camera.position.y - FOG_HIGH_FROM);
      this.fog.near = FOG_NEAR + high * 2;
      this.fog.far = FOG_FAR + high * FOG_HIGH_GAIN;
      this.props.update(p.pos.x, p.pos.z, this.clock);
      this.terrain?.update(this.camera.position.x, this.camera.position.z);
      this.water.update(this.clock);
      this.signs.update(this.clock, this.camera.position, day, s.found, s.minorsTaken, s.marksRead);
      this.forestBeacons.update(this.clock, day);
      for (const f of this.beacons) {
        const d = f.position.distanceTo(this.camera.position);
        // de dia é só a chama no topo da torre (crescida, virava um quadrado vermelho solto no céu); o lume cresce com a noite
        f.scale.setScalar(Math.max(1, ((1 - day) * d) / BEACON_FULL) * (1 + 0.12 * Math.sin(this.clock * 9 + f.position.x)));
      }
      // os sulcos das pedras rúnicas só acendem de noite; a das Pedras de Pé apaga depois do toque
      const night = isNight(s.hours);
      const stones = place("pedras");
      for (const r of this.runes) {
        const at = r.userData.at as { x: number; z: number };
        const spent = s.story.flags.runa && Math.hypot(at.x - stones.x, at.z - stones.z) < 30;
        r.visible = night && !spent;
      }
    }
    this.lantern.intensity = under ? 7 : 6 * (1 - day);
    this.lightCrypt(s, under);

    this.figures = s.duel !== null;
    this.blobN = 0;
    this.drawActors(s);
    this.drawFolk(s);
    if (!this.figures && !under) this.figures = this.cutNear();
    this.blobs.count = this.blobN;
    this.blobs.visible = !under && day > 0.3 && this.blobN > 0;
    this.blobs.instanceMatrix.needsUpdate = true;
    this.drawShots(s);
    // o saco fica onde o besteiro caiu: no vale ou dentro da cripta
    this.sack.visible = s.sack !== null && (s.sack.zone === "cripta") === under;
    if (s.sack) this.sack.position.set(s.sack.x, (s.sack.zone === "cripta" ? CRYPT_Y : groundAt(s.sack.x, s.sack.z)) + 0.3, s.sack.z);
    if (s.zone !== this.lastZone || (s.duel !== null) !== this.lastDuel || this.sack.visible !== this.lastSack) this.shadowEpoch++;
    this.lastZone = s.zone;
    this.lastDuel = s.duel !== null;
    this.lastSack = this.sack.visible;

    // o mapa de sombra só se refaz quando o foco, o sol ou o que projeta sombra mudou
    const sun = this.sky.sun;
    const si = this.shadowIn;
    si.on = sun.shadow.autoUpdate;
    si.ka = this.sky.shadowA;
    si.kb = this.sky.shadowB;
    si.sx = sun.position.x - sun.target.position.x;
    si.sy = sun.position.y - sun.target.position.y;
    si.sz = sun.position.z - sun.target.position.z;
    si.epoch = this.shadowEpoch + this.props.revision + this.signs.revision;

    // de que lado veio o golpe: na hora em que o dano sobe, guarda o rumo do inimigo em combate mais perto
    if (p.hurtT > this.lastHurtT) this.hurtFrom = this.foeD < 40 && !s.duel ? Math.atan2(this.foeZ - p.pos.z, this.foeX - p.pos.x) : null;
    this.lastHurtT = p.hurtT;
    let hurtDir: number | undefined;
    if (this.hurtFrom !== null && p.hurtT > 0) {
      // rumo no mundo → na tela: x pra direita da câmera, y pra frente dela (yaw 0 olha pra −z)
      const dx = Math.cos(this.hurtFrom);
      const dz = Math.sin(this.hurtFrom);
      const yaw = p.yaw;
      hurtDir = Math.atan2(-dx * Math.sin(yaw) - dz * Math.cos(yaw), dx * Math.cos(yaw) - dz * Math.sin(yaw));
    }
    this.scene.updateMatrixWorld();
    // brasa do mundo: de dia só de perto (ponto com dono), de noite de longe (a luz é o chamariz)
    setGlowDay(dayK(s.hours));
    this.obra.render(this.renderer, this.scene, this.camera, {
      hurt: Math.min(1, p.hurtT * 2.5),
      hurtDir,
      figures: this.figures,
      openNight: !under,
      skyPaper: under ? undefined : this.sky.paper,
      sun: under ? undefined : this.sky.sunTrue,
      danger: !s.dead && p.hp < p.maxHp * 0.3 ? 1 : 0,
      focus: Math.min(1, p.focus),
      time: this.clock,
      day: under ? 0 : dayK(s.hours),
      groundLift: under ? 1 : groundLift(s.hours),
      fade,
      shadow: this.shadowGate.due(si, this.clock),
    });
  }
}
