import { botInput } from "./lib/bot";
import { chooseUpgrade, createGame, step, type GameEvent, type State } from "./lib/game";
import { bar } from "./lib/hud";
import { dragonName } from "./lib/kinds";
import type { Input } from "./lib/player";
import { T } from "./lib/tuning";
import { upgradeById } from "./lib/upgrades";
import { View } from "./render/view";
import { Sfx } from "./sfx";

const STEP = 1 / 120;
const SENS = 0.0022;
const BEST_KEY = "besteiro.melhor";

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
const bannerEl = el("banner");

const params = new URLSearchParams(location.search);
/** `?demo`: o bot joga sozinho (vitrine e screenshot). `?seed=N` fixa a luta. */
const demo = params.has("demo");
/** `?aim`: força a pose de mira (só visual), pra conferir a besta no `?demo`. */
const forceAim = params.has("aim");
const fixedSeed = Number(params.get("seed")) || (demo ? 1 : 0);
const newSeed = () => fixedSeed || (Date.now() % 100000) + 1;

const view = new View(canvas);
/** `?zoo`: vitrine do dragão, com a câmera orbitando de perto (use com `?demo`). */
view.showcase = params.has("zoo");
const sfx = new Sfx();
let game: State = createGame(newSeed(), T.arenaHpScale);
let started = demo;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;

// ---- entrada ---------------------------------------------------------------
const keys = new Set<string>();
let yaw = 0;
let pitch = 0;
let fire = false;
let aim = false;
let dashQueued = false;
let healQueued = false;
let hitT = 0;
let slowT = 0; // câmera lenta da esquiva perfeita
let freezeT = 0; // travadinha no crítico
let wonT = 0; // há quanto tempo a tela de melhorias está aberta

const locked = () => document.pointerLockElement === canvas;
const running = () => demo || (started && locked());

function restart(): void {
  game = createGame(newSeed(), T.arenaHpScale);
  yaw = 0;
  pitch = 0;
}

function banner(text: string): void {
  bannerEl.textContent = text;
  bannerEl.classList.remove("show");
  void bannerEl.offsetWidth; // reinicia a animação
  bannerEl.classList.add("show");
}

function pick(index: number): void {
  if (!chooseUpgrade(game, index)) return;
  sfx.play({ type: "round" });
  banner(dragonName(game.round));
}

canvas.addEventListener("click", () => {
  sfx.unlock();
  if (demo) return;
  if (!started) banner(dragonName(1));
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
  if (e.code === "KeyQ") healQueued = true;
  if (e.code === "KeyR" && (game.status === "lost" || demo)) restart();
  if (e.code === "KeyM") sfx.muted = !sfx.muted;
  if (e.code === "KeyE") view.toggleEdges();
  if (e.code === "Minus") view.setCell(view.cellH - 2);
  if (e.code === "Equal") view.setCell(view.cellH + 2);
  if (game.status === "won" && wonT > 0.6) {
    const n = ["Digit1", "Digit2", "Digit3"].indexOf(e.code);
    if (n >= 0) pick(n);
  }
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
    heal: healQueued,
    fire,
    aim,
    yaw,
    pitch,
  };
  dashQueued = false;
  healQueued = false;
  return input;
}

// ---- HUD -------------------------------------------------------------------
function float(text: string, at: { x: number; y: number } | null, cls: string): void {
  if (!at) return;
  const d = document.createElement("div");
  d.className = `dmg ${cls}`;
  d.textContent = text;
  d.style.left = `${at.x + (Math.random() - 0.5) * 30}px`;
  d.style.top = `${at.y}px`;
  document.body.appendChild(d);
  d.addEventListener("animationend", () => d.remove());
}

const center = () => ({ x: innerWidth / 2, y: innerHeight * 0.42 });

function drawHud(): void {
  const { player: p, dragon: d, bow } = game;
  bossEl.textContent = `${dragonName(game.round)}${d.enraged ? " · ENFURECIDO" : ""}\n${bar(d.hp / d.maxHp, 56)}`;
  bossEl.classList.toggle("enraged", d.enraged);
  vitalsEl.textContent =
    `VIDA   ${bar(p.hp / p.maxHp, 22)} ${Math.ceil(p.hp)}\n` +
    `FÔLEGO ${bar(p.stamina / p.maxStamina, 22)}\n` +
    `FRASCO ${"(+)".repeat(p.flasks)}${"( )".repeat(Math.max(0, game.stats.maxFlasks - p.flasks))}${p.drinkT > 0 ? "  bebendo..." : ""}`;
  const state = p.focus > 0 ? "** FOCO **  >>===>" : bow.loaded ? "armada  >>--->" : bar(1 - bow.reloadT / game.stats.reload, 8);
  bowEl.textContent = `RODADA ${game.round}${best > 1 ? `  ·  recorde ${best}` : ""}\nBESTA  ${state}`;
  bowEl.classList.toggle("focus", p.focus > 0);
  crossEl.textContent = hitT > 0 ? "x" : aim ? "·" : p.focus > 0 ? "<+>" : "+";
  crossEl.classList.toggle("hit", hitT > 0);
  crossEl.classList.toggle("focus", p.focus > 0 && hitT <= 0);

  let msg = "";
  if (game.status === "won" && wonT > 0.6) {
    const lines = game.offers.map((id, i) => {
      const u = upgradeById(id);
      return u ? `[ ${i + 1} ]  ${u.name.padEnd(20)} ${u.desc}` : "";
    });
    msg = `${dragonName(game.round)} ABATIDO\n\nescolha uma melhoria\n\n${lines.join("\n")}\n\na seguir: ${dragonName(game.round + 1)}`;
  } else if (!demo) {
    if (!started) {
      msg =
        "B E S T E I R O\n\num besteiro, uma besta, uma linhagem de dragões\n\n" +
        "WASD  andar            MOUSE  olhar\n" +
        "CLIQUE  atirar         BOTÃO DIREITO  mirar\n" +
        "ESPAÇO  pular          SHIFT  esquivar\n" +
        "Q  frasco de cura      - / =  tamanho do glifo\n" +
        "E  contorno            M  som\n\n" +
        "a cabeça leva dano crítico · pule a onda de choque e o chão em chamas\n" +
        "esquive NA HORA do golpe: o tempo desacelera e o próximo virote sai dobrado\n\n" +
        "[ clique para começar ]";
    } else if (game.status === "lost") {
      msg = `VOCÊ MORREU\n\nchegou ao ${dragonName(game.round)} (rodada ${game.round})\n\n[ R ] tentar de novo`;
    } else if (!locked()) msg = "PAUSADO\n\n[ clique para voltar ]";
  }
  if (msgEl.textContent !== msg) msgEl.textContent = msg;
}

function react(e: GameEvent): void {
  sfx.play(e);
  switch (e.type) {
    case "hit":
      hitT = 0.12;
      float(e.crit ? `${e.dmg}!` : `${e.dmg}`, view.project(e.pos), e.crit ? "crit" : "");
      if (e.crit) freezeT = 0.045;
      break;
    case "perfect":
      slowT = 0.55;
      float("ESQUIVA PERFEITA", center(), "perfect");
      break;
    case "healed":
      float("+ vida", center(), "heal");
      break;
    case "enrage":
      banner("ENFURECIDO");
      break;
    case "won":
      wonT = 0;
      if (game.round > best) {
        best = game.round;
        localStorage.setItem(BEST_KEY, String(best));
      }
      break;
  }
}

// ---- laço ------------------------------------------------------------------
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  const events: GameEvent[] = [];

  // o tempo do jogo: para um instante no crítico, anda devagar na esquiva perfeita
  freezeT = Math.max(0, freezeT - real);
  slowT = Math.max(0, slowT - real);
  const dt = freezeT > 0 ? 0 : real * (slowT > 0 ? 0.3 : 1);

  if (running()) {
    acc += dt;
    while (acc >= STEP) {
      step(game, readInput(), STEP);
      events.push(...game.events);
      acc -= STEP;
    }
    if (game.status === "won") {
      wonT += real;
      if (demo && wonT > 2.5) pick(0);
    }
  }

  events.forEach(react);
  hitT = Math.max(0, hitT - real);

  view.render(game, events, running() ? dt : 0, aim || forceAim);
  drawHud();
}

if (demo) banner(dragonName(1));
requestAnimationFrame(frame);
