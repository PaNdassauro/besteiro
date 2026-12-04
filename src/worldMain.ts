import { clockText, dayPart } from "./lib/daylight";
import { bar, compass, yawTo, type Marker } from "./lib/hud";
import { createOverworld, stepOverworld, type Overworld, type WorldEvent } from "./lib/overworld";
import type { Input } from "./lib/player";
import { groundAt } from "./lib/world/field";
import { PLACES, ROADS, place } from "./lib/world/layout";
import { WorldView } from "./render/worldView";
import { Sfx } from "./sfx";

const STEP = 1 / 120;
const SENS = 0.0022;

function el<E extends HTMLElement>(id: string): E {
  const e = document.getElementById(id);
  if (!e) throw new Error(`falta #${id} no index.html`);
  return e as E;
}

const canvas = el<HTMLCanvasElement>("view");
const compassEl = el("compass");
const whereEl = el("where");
const vitalsEl = el("vitals");
const bowEl = el("bow");
const msgEl = el("msg");
const bannerEl = el("banner");
el("boss").textContent = "";

const params = new URLSearchParams(location.search);
/** `?tour`: o besteiro anda sozinho pelas estradas (vitrine e screenshot). */
const tour = params.has("tour");
/** `?at=x,z`: começa ali. `?yaw=` `?pitch=`: pra onde olha. `?hour=`: que horas são. `?pal=`: paleta. */
const at = params.get("at")?.split(",").map(Number);

const view = new WorldView(canvas);
const sfx = new Sfx();
const game: Overworld = createOverworld();
let yaw = Number(params.get("yaw") ?? 0);
let pitch = Number(params.get("pitch") ?? 0);
if (at && at.length === 2 && at.every(Number.isFinite)) {
  game.player.pos = { x: at[0], y: groundAt(at[0], at[1]), z: at[1] };
}
if (params.has("hour")) game.hours = Number(params.get("hour")) % 24;
if (params.has("pal")) for (let i = 0; i < Number(params.get("pal")); i++) view.cyclePalette();
if (params.has("cell")) view.setCell(Number(params.get("cell")));
let started = tour || params.has("go");

// ---- entrada ---------------------------------------------------------------
const keys = new Set<string>();
let fire = false;
let aim = false;
let dashQueued = false;
let fadeT = 1.2;

const locked = () => document.pointerLockElement === canvas;
const running = () => tour || params.has("go") || (started && locked());

function banner(text: string): void {
  bannerEl.textContent = text;
  bannerEl.classList.remove("show");
  void bannerEl.offsetWidth;
  bannerEl.classList.add("show");
}

canvas.addEventListener("click", () => {
  sfx.unlock();
  if (tour) return;
  started = true;
  if (!locked()) void canvas.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  if (!locked()) {
    keys.clear();
    fire = false;
    aim = false;
  }
});
document.addEventListener("mousemove", (e) => {
  if (!locked()) return;
  const k = SENS * (aim ? 0.55 : 1);
  yaw -= e.movementX * k;
  pitch = Math.min(1.5, Math.max(-1.5, pitch - e.movementY * k));
});
document.addEventListener("mousedown", (e) => {
  if (!locked()) return;
  if (e.button === 0) fire = true;
  if (e.button === 2) aim = true;
});
document.addEventListener("mouseup", (e) => {
  if (e.button === 0) fire = false;
  if (e.button === 2) aim = false;
});
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") dashQueued = true;
  if (e.code === "KeyM") sfx.muted = !sfx.muted;
  if (e.code === "KeyO") view.toggleEdges();
  if (e.code === "KeyP") banner(`paleta: ${view.cyclePalette().name}`);
  if (e.code === "KeyT") {
    game.hours = (game.hours + 1) % 24;
    banner(`${clockText(game.hours)} · ${dayPart(game.hours)}`);
  }
  if (e.code === "Minus") view.setCell(view.cellH - 1);
  if (e.code === "Equal") view.setCell(view.cellH + 1);
  if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
});
document.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
window.addEventListener("resize", () => view.resize());

const axis = (neg: string[], pos: string[]) =>
  (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);

// ---- passeio automático (?tour) ----------------------------------------------
const tourPath = [...ROADS[0], ...ROADS[1], ...ROADS[2]];
let tourI = 1;
function tourInput(): Input {
  const p = game.player.pos;
  let target = tourPath[tourI];
  while (Math.hypot(target.x - p.x, target.z - p.z) < 4 && tourI < tourPath.length - 1) target = tourPath[++tourI];
  const want = yawTo(p.x, p.z, target.x, target.z);
  yaw += Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * 0.02;
  pitch = -0.05 + Math.sin(game.time * 0.3) * 0.08;
  return { moveX: 0, moveZ: 1, jump: false, dash: false, heal: false, fire: false, aim: false, yaw, pitch };
}

function readInput(): Input {
  if (tour) return tourInput();
  const input: Input = {
    moveX: axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]),
    moveZ: axis(["KeyS", "ArrowDown"], ["KeyW", "ArrowUp"]),
    jump: keys.has("Space"),
    dash: dashQueued,
    heal: false,
    fire,
    aim,
    yaw,
    pitch,
  };
  dashQueued = false;
  return input;
}

// ---- HUD ----------------------------------------------------------------------
function drawHud(): void {
  const p = game.player;
  const markers: Marker[] = [];
  for (const pl of PLACES) {
    if (pl.discover <= 0) continue;
    const d = Math.hypot(pl.x - p.pos.x, pl.z - p.pos.z);
    if (d < 12) continue;
    if (game.discovered.includes(pl.id)) markers.push({ yaw: yawTo(p.pos.x, p.pos.z, pl.x, pl.z), glyph: "o" });
    else if (d < 160) markers.push({ yaw: yawTo(p.pos.x, p.pos.z, pl.x, pl.z), glyph: "?" });
  }
  const strip = compass(p.yaw, 61, Math.PI * 0.75, markers);
  compassEl.textContent = `<${strip}>`;
  whereEl.textContent = `${game.at ? place(game.at).name : "Brumafria"}\n${clockText(game.hours)} · ${dayPart(game.hours)}`;
  vitalsEl.textContent = `VIDA   ${bar(p.hp / p.maxHp, 22)}\nFÔLEGO ${bar(p.stamina / p.maxStamina, 22)}`;
  bowEl.textContent = "";

  let msg = "";
  if (!tour && !params.has("go")) {
    if (!started) {
      msg =
        "B E S T E I R O\n\nas terras de brumafria\n\n" +
        "os dragões voltaram ao pico da cinza.\nvocê chega pela estrada do sul com uma besta e nada mais.\n\n" +
        "WASD  andar          MOUSE  olhar          ESPAÇO  pular\n" +
        "SHIFT  esquivar      T  esperar uma hora   P  paleta\n" +
        "O  contorno          - / =  tamanho da letra\n\n" +
        "[ clique para começar ]";
    } else if (!locked()) msg = "PAUSADO\n\n[ clique para voltar ]";
  }
  if (msgEl.textContent !== msg) msgEl.textContent = msg;
}

function react(e: WorldEvent): void {
  if (e.type === "discover") {
    banner(`DESCOBERTO · ${place(e.place).name}`);
    sfx.play({ type: "round" });
  } else if (e.type === "jump") sfx.play({ type: "jump" });
}

// ---- laço -----------------------------------------------------------------------
let last = performance.now();
let acc = 0;
let frames = 0;
let fpsT = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  const events: WorldEvent[] = [];
  if (running()) {
    acc += real;
    while (acc >= STEP) {
      stepOverworld(game, readInput(), STEP);
      events.push(...game.events);
      acc -= STEP;
    }
  } else {
    // parado na tela de título: o olhar ainda vale, pra câmera não ficar torta
    game.player.yaw = yaw;
    game.player.pitch = pitch;
  }
  events.forEach(react);
  fadeT = Math.max(0, fadeT - real);
  view.render(game, real, aim, Math.min(1, fadeT));
  drawHud();
  frames++;
  fpsT += real;
  if (fpsT > 1) {
    (window as unknown as { __fps: number }).__fps = frames / fpsT;
    frames = 0;
    fpsT = 0;
  }
}

requestAnimationFrame(frame);
