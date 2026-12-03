import { botInput } from "./lib/bot";
import { createGame, step, type GameEvent, type State } from "./lib/game";
import { bar } from "./lib/hud";
import type { Input } from "./lib/player";
import { T } from "./lib/tuning";
import { View } from "./render/view";
import { Sfx } from "./sfx";

const STEP = 1 / 120;
const SENS = 0.0022;

function el<E extends HTMLElement>(id: string): E {
  const e = document.getElementById(id);
  if (!e) throw new Error(`falta #${id} no index.html`);
  return e as E;
}

const canvas = el<HTMLCanvasElement>("view");
const bossEl = el("boss");
const vitalsEl = el("vitals");
const bowEl = el("bow");
const crossEl = el("cross");
const msgEl = el("msg");

const params = new URLSearchParams(location.search);
/** `?demo`: o bot joga sozinho (vitrine e screenshot). `?seed=N` fixa a luta. */
const demo = params.has("demo");
/** `?aim`: força a pose de mira (só visual), pra conferir a besta no `?demo`. */
const forceAim = params.has("aim");
const seed = Number(params.get("seed")) || (demo ? 1 : (Date.now() % 100000) + 1);

const view = new View(canvas);
const sfx = new Sfx();
let game: State = createGame(seed);
let started = demo;

// ---- entrada ---------------------------------------------------------------
const keys = new Set<string>();
let yaw = 0;
let pitch = 0;
let fire = false;
let aim = false;
let dashQueued = false;
let hitT = 0;

const locked = () => document.pointerLockElement === canvas;
const running = () => demo || (started && locked());

function restart(): void {
  game = createGame(demo ? seed : (Date.now() % 100000) + 1);
  yaw = 0;
  pitch = 0;
}

canvas.addEventListener("click", () => {
  sfx.unlock();
  if (demo) return;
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
  if (e.code === "KeyR" && (game.status !== "playing" || demo)) restart();
  if (e.code === "KeyM") sfx.muted = !sfx.muted;
  if (e.code === "KeyE") view.toggleEdges();
  if (e.code === "Minus") view.setCell(view.cellH - 2);
  if (e.code === "Equal") view.setCell(view.cellH + 2);
  if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
});
document.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
window.addEventListener("resize", () => view.resize());

const axis = (neg: string[], pos: string[]) =>
  (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);

function readInput(): Input {
  if (demo) return botInput(game);
  const input: Input = {
    moveX: axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]),
    moveZ: axis(["KeyS", "ArrowDown"], ["KeyW", "ArrowUp"]),
    jump: keys.has("Space"),
    dash: dashQueued,
    fire,
    aim,
    yaw,
    pitch,
  };
  dashQueued = false;
  return input;
}

// ---- HUD -------------------------------------------------------------------
function floatDamage(e: Extract<GameEvent, { type: "hit" }>): void {
  const at = view.project(e.pos);
  if (!at) return;
  const d = document.createElement("div");
  d.className = e.crit ? "dmg crit" : "dmg";
  d.textContent = e.crit ? `${e.dmg}!` : `${e.dmg}`;
  d.style.left = `${at.x + (Math.random() - 0.5) * 30}px`;
  d.style.top = `${at.y}px`;
  document.body.appendChild(d);
  d.addEventListener("animationend", () => d.remove());
}

function drawHud(): void {
  const { player: p, dragon: d, bow } = game;
  bossEl.textContent = `${d.enraged ? "DRAGÃO ENFURECIDO" : "DRAGÃO"}\n${bar(d.hp / d.maxHp, 48)}`;
  bossEl.classList.toggle("enraged", d.enraged);
  vitalsEl.textContent = `VIDA   ${bar(p.hp / T.playerHp, 20)} ${Math.ceil(p.hp)}\nFÔLEGO ${bar(p.stamina / T.stamina, 20)}`;
  bowEl.textContent = bow.loaded ? "BESTA  armada  >>--->" : `BESTA  ${bar(1 - bow.reloadT / T.reload, 8)}`;
  crossEl.textContent = hitT > 0 ? "x" : aim ? "·" : "+";
  crossEl.classList.toggle("hit", hitT > 0);

  let msg = "";
  if (!demo) {
    if (!started) {
      msg =
        "B E S T E I R O\n\num besteiro, uma besta, um dragão\n\n" +
        "WASD  andar          MOUSE  olhar\n" +
        "CLIQUE  atirar       BOTÃO DIREITO  mirar\n" +
        "ESPAÇO  pular        SHIFT  esquivar\n" +
        "- / =  tamanho do glifo     E  contorno     M  som\n\n" +
        "a cabeça leva dano crítico · pule a onda de choque\n\n[ clique para começar ]";
    } else if (game.status === "won") msg = "DRAGÃO ABATIDO\n\n[ R ] lutar de novo";
    else if (game.status === "lost") msg = "VOCÊ MORREU\n\n[ R ] tentar de novo";
    else if (!locked()) msg = "PAUSADO\n\n[ clique para voltar ]";
  }
  if (msgEl.textContent !== msg) msgEl.textContent = msg;
}

// ---- laço ------------------------------------------------------------------
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const events: GameEvent[] = [];

  if (running()) {
    acc += dt;
    while (acc >= STEP) {
      step(game, readInput(), STEP);
      events.push(...game.events);
      acc -= STEP;
    }
  }

  for (const e of events) {
    sfx.play(e);
    if (e.type === "hit") {
      hitT = 0.12;
      floatDamage(e);
    }
  }
  hitT = Math.max(0, hitT - dt);

  view.render(game, events, running() ? dt : 0, aim || forceAim);
  drawHud();
}

requestAnimationFrame(frame);
