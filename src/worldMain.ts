import { clockText, dayPart } from "./lib/daylight";
import type { GameEvent } from "./lib/game";
import { bar, COMPASS_SPAN, compass, compassCaption, compassFocus, compassMarks, growlLine, growlMix, howlLine, howlMix, introduceNames, listRow, MARKER_LABEL, num, slamLine, promptBox, snapCenter, snapUp, tally, targetName, wrapList, wrapText, yawTo, type Box, type Intro, type Marker, type NamedSpot } from "./lib/hud";
import {
  chooseDialogue,
  choosePerk,
  createOverworld,
  dangersNow,
  hintedFinds,
  hintedMarks,
  scoutedNow,
  hintedMinors,
  interact,
  loadGame,
  nearThreat,
  respawn,
  saveGame,
  stepOverworld,
  summit,
  type Overworld,
  type WorldEvent,
} from "./lib/overworld";
import { midGame } from "./lib/midgame";
import type { Input } from "./lib/player";
import { ACTOR } from "./lib/rpg/actors";
import { cellOf, mapLegend, renderMap, type MapMarker } from "./lib/rpg/map";
import { wolfDens } from "./lib/rpg/minorRewards";
import { DANGER_GLYPH, scoutReveal, snareMark } from "./lib/rpg/scout";
import { ITEMS, journal, journalNotes, npcs, trophies, viewTalk, xpForLevel, type ItemId, type StoryEvent } from "./lib/rpg/story";
import { upgradeById } from "./lib/upgrades";
import { crypt, CRYPT_Y } from "./lib/world/crypt";
import { groundAt } from "./lib/world/field";
import { finds } from "./lib/world/finds";
import { minors } from "./lib/world/minor";
import { WAYMARKS, type WaymarkKind } from "./lib/world/sites";
import { PLACES, ROADS, place, type PlaceId } from "./lib/world/layout";
import { gridFor, PALETTES } from "./render/obra";
import { WorldView } from "./render/worldView";
import { Sfx } from "./sfx";

const STEP = 1 / 120;
const SENS = 0.0022;
const SAVE_KEY = "besteiro.save.v2";
const PALETTE_KEY = "besteiro.paleta";

function el<E extends HTMLElement>(id: string): E {
  const e = document.getElementById(id);
  if (!e) throw new Error(`falta #${id} no index.html`);
  return e as E;
}

const canvas = el<HTMLCanvasElement>("view");
const compassEl = el("compass");
const whereEl = el("where");
const questEl = el("quest");
const vitalsEl = el("vitals");
const bowEl = el("bow");
const bossEl = el("boss");
const markEl = el("mark");
const markAt = { x: 0, y: 0 };
/** Até que distância o `!` aparece em cima do alvo da missão (além disso, só na bússola). */
const MARK_RANGE = 70;
const promptEl = el("prompt");
const toastsEl = el("toasts");
const crossEl = el("cross");
const panelEl = el("panel");
const msgEl = el("msg");
const bannerEl = el("banner");

const params = new URLSearchParams(location.search);
/** `?tour`: o besteiro anda sozinho pelas estradas (vitrine e screenshot). */
const tour = params.has("tour");
/** `?go`: roda sem travar o mouse (prints). Com `?go`, `?tour` ou `?new` o jogo salvo é ignorado. */
const demo = tour || params.has("go");
/** `?at=x,z`: começa ali. `?yaw=` `?pitch=`: pra onde olha. `?hour=`: que horas são. `?pal=`: paleta. */
const at = params.get("at")?.split(",").map(Number);

const view = new WorldView(canvas);
const sfx = new Sfx();
// pra depurar pelo console e pelos scripts de print
(window as unknown as { __view: WorldView }).__view = view;

/** localStorage pode não existir (modo privado, iframe): nunca derruba o jogo. */
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    console.warn("besteiro: sem acesso ao armazenamento local", err);
    return null;
  }
}
function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (err) {
    console.warn("besteiro: não deu pra salvar", err);
  }
}

const savedText = demo || params.has("new") ? null : stored(SAVE_KEY);
const loaded = savedText ? loadGame(savedText) : null;
if (savedText && !loaded) console.warn("besteiro: o jogo salvo não é válido e foi ignorado");
const game: Overworld = loaded ?? createOverworld();
(window as unknown as { __game: Overworld }).__game = game;
let yaw = Number(params.get("yaw") ?? (loaded ? game.player.yaw : 0));
let pitch = Number(params.get("pitch") ?? 0);

let paletteI = 0;
function applyPalette(i: number): void {
  paletteI = ((i % PALETTES.length) + PALETTES.length) % PALETTES.length;
  const p = view.setPalette(paletteI);
  const hex = (n: number): string => `#${n.toString(16).padStart(6, "0")}`;
  const root = document.documentElement.style;
  root.setProperty("--ink", hex(p.ink));
  root.setProperty("--paper", hex(p.paper));
  root.setProperty("--accent", hex(p.accent));
}
applyPalette(Number(params.get("pal") ?? stored(PALETTE_KEY) ?? 0) || 0);

if (at && at.length === 2 && at.every(Number.isFinite)) {
  game.player.pos = { x: at[0], y: groundAt(at[0], at[1]), z: at[1] };
}
if (params.has("hour")) game.hours = Number(params.get("hour")) % 24;
if (params.has("cell")) view.setCell(Number(params.get("cell")));
// `?tune=exposure:2,lo:0.1`: ajuste fino do filtro (calibragem por print)
for (const kv of (params.get("tune") ?? "").split(",")) {
  const [k, v] = kv.split(":");
  if (k && Number.isFinite(Number(v))) view.tune({ [k]: Number(v) });
}

// ---- painéis --------------------------------------------------------------------
type Panel = "none" | "diario" | "bolsa" | "mapa";
let panel: Panel = "none";

/** Tem algo aberto que pausa o mundo? */
const modal = (): boolean => panel !== "none" || game.talk !== null || game.perkOffers.length > 0 || game.dead;

// atalhos de print: `?crypt` (dentro da cripta), `?duel` (no cume, pedra acordada), `?talk=odila`, `?panel=mapa`
// `?mid`: um jogo pelo meio, pra print e depuração (missões em curso, pistas, achados, lugares descobertos)
if (params.has("mid")) midGame(game);
if (params.has("crypt")) {
  const c = crypt();
  game.zone = "cripta";
  const cx = Number(params.get("cx") ?? c.entry.x);
  const cz = Number(params.get("cz") ?? c.entry.z);
  game.player.pos = { x: cx, y: CRYPT_Y, z: cz };
  if (!params.has("yaw")) yaw = c.entry.yaw;
}
if (params.has("duel")) {
  const c = summit();
  game.story.quests.linhagem.stage = 4;
  game.player.pos = { x: c.x + 6, y: groundAt(c.x + 6, c.z), z: c.z };
  if (!params.has("yaw")) yaw = Math.PI / 2;
}
const talkTo = params.get("talk");
const talkNpc = talkTo ? npcs().find((n) => n.id === talkTo) : undefined;
if (talkNpc) {
  const fx = talkNpc.x - Math.sin(talkNpc.yaw) * 2.4;
  const fz = talkNpc.z - Math.cos(talkNpc.yaw) * 2.4;
  game.player.pos = { x: fx, y: groundAt(fx, fz), z: fz };
  yaw = yawTo(fx, fz, talkNpc.x, talkNpc.z);
  game.discovered.push("vau");
}
const startPanel = params.get("panel");
if (startPanel === "diario" || startPanel === "bolsa" || startPanel === "mapa") panel = startPanel;
/** `?revela`: aplica todas as marcas de batedor e laços de caçador (prints do mapa e da bússola: `?go&panel=mapa&revela`). */
if (params.has("revela")) {
  const list = minors();
  const known = { discovered: game.discovered, found: game.found, marksRead: game.marksRead };
  for (const m of list) {
    if (m.kind === "marca") scoutReveal(game.story, known, m);
    else if (m.kind === "laco") snareMark(game.story, m, wolfDens(list));
  }
}
/** `?uivo`: de 3 em 3 s solta um uivo de 40 m a leste (prints da linha e do som, sem esperar uma matilha de verdade). */
if (params.has("uivo")) {
  window.setInterval(() => {
    const pos = { x: game.player.pos.x + 40, y: game.player.pos.y, z: game.player.pos.z };
    game.events.push({ type: "combat", e: { type: "howl", pos } });
    drain();
  }, 3000);
}

/** Página do diário: missões (false) ou anotações (true). */
let diaryNotes = false;
let autoTalked = false;
let autoDuel = params.has("duel");
let started = demo;

// ---- entrada ---------------------------------------------------------------
const keys = new Set<string>();
let fire = false;
let aim = false;
let dashQueued = false;
let healQueued = false;
let fadeT = 1.2;
let saveT = 0;
let targetId = -1;
let targetT = 0;

const locked = () => document.pointerLockElement === canvas;
const running = () => demo || (started && locked());

function banner(text: string): void {
  bannerEl.replaceChildren();
  const span = document.createElement("span");
  span.textContent = text;
  bannerEl.append(span);
  bannerEl.classList.remove("show");
  void bannerEl.offsetWidth;
  bannerEl.classList.add("show");
}

function toast(text: string, big = false, brief = false): void {
  const t = document.createElement("div");
  t.className = big ? "toast big" : brief ? "toast brief" : "toast";
  t.textContent = text;
  toastsEl.append(t);
  while (toastsEl.children.length > 6) toastsEl.firstElementChild?.remove();
  window.setTimeout(() => t.remove(), brief ? 2600 : 5200);
}

function floatText(pos: { x: number; y: number; z: number }, text: string, cls: string): void {
  const scr = view.project(pos);
  if (!scr) return;
  const d = document.createElement("div");
  d.className = `dmg ${cls}`;
  d.textContent = text;
  d.style.left = `${scr.x}px`;
  d.style.top = `${scr.y}px`;
  document.body.append(d);
  window.setTimeout(() => d.remove(), 720);
}

function save(): void {
  if (demo) return;
  store(SAVE_KEY, saveGame(game));
}

function doInteract(): void {
  if (game.dead) {
    respawn(game);
    fadeT = 1.2;
    drain();
    save();
    return;
  }
  const turned = interact(game);
  if (turned !== null) {
    yaw = turned;
    pitch = 0;
    fadeT = 0.9;
  }
  drain();
}

/** Eventos gerados fora do passo (interagir, escolher fala) também viram som e aviso. */
function drain(): void {
  const list = game.events;
  game.events = [];
  list.forEach(react);
}

function pick(i: number): void {
  if (game.talk) {
    chooseDialogue(game, i);
    drain();
    if (!game.talk) save();
  } else if (game.perkOffers.length > 0) {
    if (choosePerk(game, i)) {
      sfx.play({ type: "round" });
      drain();
      save();
    }
  }
}

function toggle(p: Panel): void {
  if (game.talk || game.perkOffers.length > 0 || game.dead) return;
  panel = panel === p ? "none" : p;
}

canvas.addEventListener("click", () => {
  sfx.unlock();
  if (tour) return;
  started = true;
  if (!locked() && !params.has("go")) void canvas.requestPointerLock();
});
document.addEventListener("pointerlockchange", () => {
  if (!locked()) {
    keys.clear();
    fire = false;
    aim = false;
    save();
  }
});
document.addEventListener("mousemove", (e) => {
  if (!locked() || modal()) return;
  const k = SENS * (aim ? 0.55 : 1);
  yaw -= e.movementX * k;
  pitch = Math.min(1.5, Math.max(-1.5, pitch - e.movementY * k));
});
document.addEventListener("mousedown", (e) => {
  if (!locked() || modal()) return;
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
  const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
  if (digit) pick(Number(digit[2]) - 1);
  switch (e.code) {
    case "ShiftLeft":
    case "ShiftRight":
      dashQueued = true;
      break;
    case "KeyQ":
      healQueued = true;
      break;
    case "KeyE":
    case "Enter":
      if (game.talk || game.perkOffers.length > 0) pick(0);
      else if (panel !== "none") panel = "none";
      else doInteract();
      break;
    case "KeyX":
    case "Backspace":
      // sai da conversa sem escolher nada
      if (game.talk) game.talk = null;
      panel = "none";
      break;
    case "KeyN":
      // com o diário aberto, N vira a página entre missões e anotações
      if (panel === "diario") diaryNotes = !diaryNotes;
      break;
    case "KeyJ":
      toggle("diario");
      break;
    case "KeyI":
    case "KeyB":
      toggle("bolsa");
      break;
    case "KeyM":
    case "Tab":
      toggle("mapa");
      break;
    case "KeyU":
      sfx.muted = !sfx.muted;
      toast(sfx.muted ? "som desligado" : "som ligado");
      break;
    case "KeyO":
      view.toggleEdges();
      break;
    case "KeyP":
      applyPalette(paletteI + 1);
      store(PALETTE_KEY, String(paletteI));
      banner(`cores: ${PALETTES[paletteI].name}`);
      break;
    case "KeyT":
      if (!modal() && !nearThreat(game) && game.zone === "mundo") {
        game.hours = (game.hours + 1) % 24;
        banner(`${clockText(game.hours)} · ${dayPart(game.hours)}`);
      }
      break;
    case "Minus":
      view.setCell(view.cellH - 1);
      break;
    case "Equal":
      view.setCell(view.cellH + 1);
      break;
    case "Delete":
      // na tela de título: apaga o jogo salvo e recomeça
      if (!started) {
        store(SAVE_KEY, null);
        location.reload();
      }
      break;
  }
  if (e.code === "Space" || e.code === "Tab" || e.code.startsWith("Arrow")) e.preventDefault();
});
document.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
window.addEventListener("resize", () => view.resize());
window.addEventListener("pagehide", save);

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

// ---- HUD ----------------------------------------------------------------------
function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** Como cada caixa do HUD se prende à grade de células: lado, margem (em células) e linha. */
type Anchor = {
  el: HTMLElement;
  x: "left" | "center" | "right";
  cols: number;
  y: "top" | "bottom" | number;
  rows: number;
  /** Caixa de cima: esta começa uma célula abaixo dela (a bússola cresce com a legenda e não pode cobrir a barra do chefe). */
  below?: HTMLElement;
};
const ANCHORS: Anchor[] = [
  { el: questEl, x: "left", cols: 2, y: "top", rows: 1 },
  { el: compassEl, x: "center", cols: 0, y: "top", rows: 1 },
  { el: bossEl, x: "center", cols: 0, y: "top", rows: 0, below: compassEl },
  { el: whereEl, x: "right", cols: 2, y: "top", rows: 1 },
  { el: vitalsEl, x: "left", cols: 2, y: "bottom", rows: 1 },
  { el: bowEl, x: "right", cols: 2, y: "bottom", rows: 1 },
];
const shapes = new WeakMap<HTMLElement, string>();
let gridSig = "";
let promptSig = "";

const boxOf = (e: HTMLElement): Box => ({ left: Number.parseFloat(e.style.left) || 0, top: Number.parseFloat(e.style.top) || 0, w: e.offsetWidth, h: e.offsetHeight });

/**
 * O aviso `[E] …` mora numa faixa fixa no pé da tela, centrado (`promptBox`): antes caía a 62% da altura, em cima da peça
 * com que se interage. Só mede de novo quando o texto, a grade ou as barras de baixo (que ele desvia) mudam.
 */
function placePrompt(W: number, H: number, cw: number, ch: number): void {
  const text = promptEl.textContent ?? "";
  if (text === "") {
    promptSig = "";
    return;
  }
  const others = [vitalsEl, bowEl].filter((e) => (e.textContent ?? "") !== "").map(boxOf);
  const sig = `${gridSig}|${text}|${others.map((o) => `${o.left},${o.top},${o.w},${o.h}`).join(";")}`;
  if (sig === promptSig) return;
  promptSig = sig;
  const st = promptEl.style;
  st.width = "";
  st.height = "";
  const box = promptBox(W, H, cw, ch, snapUp(promptEl.offsetWidth, cw), snapUp(promptEl.offsetHeight, ch), others);
  st.width = `${box.w}px`;
  st.height = `${box.h}px`;
  st.left = `${box.left}px`;
  st.top = `${box.top}px`;
}

/**
 * Prende as caixas do HUD à grade de células do filtro: canto e tamanho em múltiplos da célula,
 * pra borda da caixa nunca cortar um glifo do mundo ao meio. Só mede de novo quando o formato do
 * texto (linhas × colunas) ou a grade mudam.
 */
function snapHud(): void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const { cols, rows } = gridFor(W, H, view.cellH);
  const cw = W / cols;
  const ch = H / rows;
  const sig = `${W}x${H}/${cols}x${rows}`;
  const all = sig !== gridSig;
  gridSig = sig;
  for (const a of ANCHORS) {
    const text = a.el.textContent ?? "";
    const lines = text.split("\n");
    const shape = `${lines.length}x${Math.max(...lines.map((l) => l.length))}`;
    if (!all && shapes.get(a.el) === shape) continue;
    shapes.set(a.el, shape);
    const st = a.el.style;
    if (text === "") continue;
    st.width = "";
    st.height = "";
    const w = snapUp(a.el.offsetWidth, cw);
    const h = snapUp(a.el.offsetHeight, ch);
    st.width = `${w}px`;
    st.height = `${h}px`;
    st.left = `${a.x === "left" ? a.cols * cw : a.x === "right" ? W - a.cols * cw - w : snapCenter(W, w, cw)}px`;
    const under = a.below ? (Number.parseFloat(a.below.style.top) || 0) + (Number.parseFloat(a.below.style.height) || 0) + ch : 0;
    st.top = `${a.below ? under : a.y === "top" ? a.rows * ch : a.y === "bottom" ? H - a.rows * ch - h : Math.round((H * a.y) / ch) * ch}px`;
  }
  placePrompt(W, H, cw, ch);
}

/** Um caractere do corpo do painel com destaque: `me` (o jogador), `hot` (perigo) ou `lead` (ponto revelado). */
type PanelMark = { at: number; cls: "me" | "hot" | "lead" };

/** Monta o painel com linhas simples: título, corpo, opções numeradas e rodapé. */
function drawPanel(
  kind: string,
  title: string,
  body: string,
  options: { label: string; enabled: boolean; note?: string }[],
  foot: string,
  marks: readonly PanelMark[] = [], // caracteres do corpo a destacar (o jogador, o `%` e o `?` revelado no mapa)
): void {
  const sig = `${kind}|${title}|${body}|${options.map((o) => `${o.label}${o.enabled}${o.note ?? ""}`).join("|")}|${foot}|${marks.map((m) => `${m.at}${m.cls}`).join(",")}`;
  if (panelEl.dataset.sig === sig) return;
  panelEl.dataset.sig = sig;
  panelEl.className = kind === "mapa" ? "hud map" : "hud";
  panelEl.replaceChildren();
  const add = (cls: string, text: string): HTMLElement => {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    panelEl.append(s);
    return s;
  };
  add("title", title);
  if (body && marks.length > 0) {
    // do começo ao fim do corpo: o trecho sem destaque, depois o caractere com a classe dele
    let from = 0;
    for (const m of [...marks].filter((x) => x.at >= 0 && x.at < body.length).sort((a, b) => a.at - b.at)) {
      if (m.at < from) continue;
      if (m.at > from) add("", body.slice(from, m.at));
      add(m.cls, body[m.at]);
      from = m.at + 1;
    }
    if (from < body.length) add("", body.slice(from));
  } else if (body) add("", body);
  options.forEach((o, i) => {
    const line = add(o.enabled ? "opt" : "opt dim", "");
    const key = document.createElement("span");
    key.className = "key";
    key.textContent = String(i + 1);
    line.append(key, o.label + (o.note ? `  (${o.note})` : ""));
  });
  if (foot) add("foot", foot);
}

function clearPanel(): void {
  if (panelEl.dataset.sig === "") return;
  panelEl.dataset.sig = "";
  panelEl.replaceChildren();
}

const PERK_NOTE: Record<string, string> = {
  twin: "+1 lasca por disparo (metade do dano, sem gastar virote)",
  flask: "cabe +1 poção na bolsa, pra sempre",
};

let namedSpots: NamedSpot[] | null = null;
/** Lugares e personagens com nome: dão nome ao destino da missão pelas coordenadas. */
function spots(): NamedSpot[] {
  namedSpots ??= [...PLACES.map((q) => ({ name: q.name, x: q.x, z: q.z })), ...npcs().map((n) => ({ name: n.name, x: n.x, z: n.z }))];
  return namedSpots;
}

function activeTarget(): { x: number; z: number; title: string } | null {
  const list = journal(game.story);
  for (const e of list) if (!e.done && e.target) return { ...e.target, title: e.title };
  // antes da primeira missão o objetivo é chegar à vila: sem isso a bússola abre vazia
  if (list.length === 0) return { x: place("vau").x, z: place("vau").z, title: "A Estrada do Sul" };
  return null;
}

/** O `!` em cima do alvo da missão, preso à grade de células: "qual dessas figuras é a Odila?". */
function drawMark(): void {
  const t = game.zone === "mundo" && !modal() ? activeTarget() : null;
  const p = game.player.pos;
  const d = t ? Math.hypot(t.x - p.x, t.z - p.z) : Infinity;
  const on = t !== null && d < MARK_RANGE && d > 1.5 && view.screenOf(t.x, groundAt(t.x, t.z) + 2.5, t.z, markAt);
  markEl.style.display = on ? "block" : "none";
  if (!on) return;
  const { cols, rows } = gridFor(window.innerWidth, window.innerHeight, view.cellH);
  const cw = window.innerWidth / cols;
  const ch = window.innerHeight / rows;
  // 2 × 2 células, com fundo de tinta: de uma célula só era um risquinho que ninguém achava
  markEl.style.width = `${cw * 2}px`;
  markEl.style.height = `${ch * 2}px`;
  markEl.style.lineHeight = `${ch * 2}px`;
  markEl.style.fontSize = `${ch * 1.5}px`;
  markEl.style.left = `${(Math.round(markAt.x / cw) - 1) * cw}px`;
  markEl.style.top = `${(Math.floor(markAt.y / ch) - 1) * ch}px`;
}

/** As duas linhas do canto: a missão em curso, ou o primeiro passo antes de haver missão. */
function questText(): string {
  const list = journal(game.story);
  const first = list.find((e) => !e.done);
  if (first) return `${first.title}\n${first.objective}`;
  return list.length === 0 ? "A Estrada do Sul\nSiga a estrada até a vila de Vau do Corvo." : "";
}

function drawPanels(): void {
  const st = game.story;
  if (game.dead) {
    drawPanel("morte", "VOCÊ CAIU", "o frio de Brumafria não espera ninguém.\num quarto do seu ouro fica aqui, num saco, até você voltar pra buscar.", [], "E  acordar");
    return;
  }
  if (game.talk) {
    const v = viewTalk(st, game.talk);
    drawPanel("fala", v.speaker.toUpperCase(), `${v.text}\n`, v.options, "1–9 escolher · E escolhe a primeira · X sair");
    return;
  }
  if (game.perkOffers.length > 0) {
    const opts = game.perkOffers.map((id) => {
      const u = upgradeById(id);
      return { label: u ? `${u.name} — ${PERK_NOTE[id] ?? u.desc}` : id, enabled: true };
    });
    drawPanel("nivel", `NÍVEL ${st.level}`, "o vale te endureceu. escolha uma vantagem:\n", opts, "1–3 escolher");
    return;
  }
  if (panel === "diario") {
    const list = journal(st);
    const lines = list.length
      ? list.map((e) => (e.done ? `  [x] ${e.title}` : `  [ ] ${e.title}\n      ${e.objective}`)).join("\n")
      : "  nada anotado ainda. siga a estrada até Vau do Corvo.";
    const places = PLACES.filter((p) => p.discover > 0);
    // o que o besteiro leu e ouviu pelo caminho (cartas, páginas, inscrições): só o título e o texto
    const notes = journalNotes(st);
    if (diaryNotes) {
      // as cinco mais recentes cabem na tela; as mais antigas ficam contadas
      const shown = notes.slice(-5);
      const older = notes.length - shown.length;
      const text = notes.length
        ? shown.map((n) => `  ${n.title}\n  ${n.text}`).join("\n\n") + (older > 0 ? `\n\n  (+${older} mais ${older === 1 ? "antiga" : "antigas"})` : "")
        : "  nada lido ainda. cartas, lápides e páginas soltas que você achar ficam aqui.";
      drawPanel("diario", "DIÁRIO · ANOTAÇÕES", text, [], "N missões · J fechar");
      return;
    }
    const hints = hintedFinds(game).length + hintedMarks(game).length + hintedMinors(game).length;
    const rows = [
      listRow("lugares descobertos", tally(game.discovered.length, places.length, "nenhum ainda. siga a estrada")),
      listRow("achados fora da estrada", tally(game.found.length, finds().length, "nenhum ainda. saia da estrada")) +
        (hints > 0 ? `\n      (${hints} ${hints === 1 ? "pista marcada" : "pistas marcadas"} no mapa)` : ""),
      listRow("marcos de beira de vale lidos", tally(game.marksRead.length, WAYMARKS.length, "nenhum ainda. olhe nos vales")),
      listRow("miúdos pegos pelo caminho", tally(game.minorsTaken.length, minors().length, "nenhum ainda. olhe o chão")),
    ];
    // sem dragão abatido a linha some (zero em tela é só convite a desistir); com um, aparece a contagem
    if (game.dragons > 0) rows.push(listRow("dragões abatidos", String(game.dragons)));
    const body = `${lines}\n\n${rows.join("\n")}`;
    drawPanel("diario", "DIÁRIO", body, [], notes.length ? `N anotações (${notes.length}) · J fechar` : "J fechar");
    return;
  }
  if (panel === "bolsa") {
    const ids = Object.keys(ITEMS) as ItemId[];
    const have = ids.filter((id) => st.items[id] > 0);
    // quem a bolsa cita pelo nome se apresenta na primeira vez (ofício e lugar), e a descrição quebra com o recuo
    const seen = new Set<string>();
    const desc = (text: string): string => wrapText(introduceNames(text, peopleIntros(), seen), BAG_WRAP, 8);
    const items = have.length
      ? have.map((id) => `  ${String(st.items[id]).padStart(3)} × ${ITEMS[id].name}${id === "virote" ? ` (cabem ${st.maxBolts})` : id === "pocao" ? ` (cabem ${st.maxFlasks})` : ""}\n${desc(ITEMS[id].desc)}`).join("\n")
      : "  bolsa vazia.";
    const next = xpForLevel(st.level + 1);
    const won = trophies(st);
    const prizes = won.length ? `  troféus\n${won.map((t) => `  ${String(t.n).padStart(3)} × ${t.name}\n${desc(t.desc)}`).join("\n")}\n\n` : "";
    const body =
      `${items}\n\n  ouro   ${st.gold}${st.herbs > 0 ? `   ervas de frasco ${st.herbs} (3 dão um frasco)` : ""}\n\n${prizes}` +
      `  nível ${st.level}   experiência ${st.xp} de ${next}\n` +
      `  dano do virote ${Math.round(game.stats.boltDamage + st.boltBonus)}   tempo pra rearmar ${num(game.stats.reload)} s   tiro na cabeça ×${num(game.stats.headMult)}\n` +
      `  vida ${Math.round(game.player.hp)} de ${game.player.maxHp}   fôlego ${game.player.maxStamina}`;
    drawPanel("bolsa", "BOLSA", body, [], "I fechar");
    return;
  }
  if (panel === "mapa") {
    const markers: MapMarker[] = [];
    const t = activeTarget();
    if (t) markers.push({ x: t.x, z: t.z, glyph: "!" });
    if (game.sack) markers.push({ x: game.sack.x, z: game.sack.z, glyph: "$" });
    for (const f of finds()) if (game.found.includes(f.id)) markers.push({ x: f.x, z: f.z, glyph: "x" });
    // marco lido e miúdo pego: `+` (o que ainda não foi achado fica fora do mapa)
    for (const i of game.marksRead) markers.push({ x: WAYMARKS[i].x, z: WAYMARKS[i].z, glyph: "+" });
    for (const id of game.minorsTaken) markers.push({ x: minors()[id].x, z: minors()[id].z, glyph: "+" });
    // pista ouvida de alguém: um `*` mais ou menos por ali (a posição vem arredondada de propósito)
    for (const h of [...hintedFinds(game), ...hintedMarks(game), ...hintedMinors(game)]) markers.push({ x: h.x, z: h.z, glyph: "*" });
    // marca de batedor: o ponto revelado, exato, como `?`; laço de caçador: a matilha ou toca marcada, pelo resto do jogo
    for (const p of scoutedNow(game)) markers.push({ x: p.x, z: p.z, glyph: "?" });
    for (const d of dangersNow(game)) markers.push({ x: d.x, z: d.z, glyph: DANGER_GLYPH });
    const p = game.player;
    // quantas linhas cabem: 88% da altura menos título, legenda e rodapé (a 12 px × 1,05 por linha)
    const mapRows = Math.max(24, Math.min(46, Math.floor((window.innerHeight * 0.88 - 170) / 12.6)));
    const rows = renderMap({ cols: 110, rows: mapRows, discovered: game.discovered, player: { x: p.pos.x, z: p.pos.z, yaw: p.yaw }, markers });
    const me = cellOf(110, mapRows, p.pos.x, p.pos.z);
    // `%` (matilha) e `?` (ponto revelado) ganham cor: no meio de tanto `"` e `#` ninguém os achava (só o desenho, os glifos são os mesmos)
    const hot: PanelMark[] = [];
    const lit = (x: number, z: number, glyph: string, cls: PanelMark["cls"]): void => {
      const { c, r } = cellOf(110, mapRows, x, z);
      if (rows[r]?.[c] === glyph) hot.push({ at: r * 111 + c, cls });
    };
    for (const d of game.story.dangers) lit(d.x, d.z, DANGER_GLYPH, "hot");
    for (const sp of scoutedNow(game)) lit(sp.x, sp.z, "?", "lead");
    const all = mapLegend(game.discovered);
    const known = all.filter((l) => !l.startsWith("?"));
    const hidden = all.length - known.length;
    const legend = wrapList(hidden > 0 ? [...known, `?  ${hidden} lugares por descobrir`] : known, 110);
    drawPanel(
      "mapa",
      "TERRAS DE BRUMAFRIA",
      `${rows.join("\n")}\n\n${legend}\no quadro em cor é você (a seta mostra pra onde olha)   ! objetivo   ? por descobrir   * pista   x achado   + marco ou miúdo   ${DANGER_GLYPH} matilha de lobos   $ seu ouro\n= estrada   ~ água   " mata   # penhasco   ^ neve`,
      [],
      "M fechar",
      // posição do jogador no texto: linha × (colunas + a quebra de linha) + coluna
      [...hot, { at: me.r * 111 + me.c, cls: "me" }],
    );
    return;
  }
  clearPanel();
}

/** Colunas que cabem numa linha da bolsa (medido em print: 60 com o recuo de 8; a de antes, de 60, cabia inteira). */
const BAG_WRAP = 60;
/** A preposição de cada lugar (`de Vau do Corvo`, `da Mina Velha`): o nome do lugar não diz o artigo. */
const PLACE_PREP: Readonly<Record<PlaceId, string>> = {
  estrada: "da", vau: "de", encruzilhada: "da", pedras: "das", forte: "do", torre: "da", lago: "do", mina: "da", pico: "do", tumulo: "do", acampamento: "do",
};
/** Quem tem ofício e lugar fixos no vale: os que a bolsa e as falas citam sem apresentar. */
const INTRO_NPCS = ["odila", "bram", "saga", "torvo", "ilse", "hakon", "dago"] as const;
let introCache: Intro[] | null = null;
/** `Dago, o mineiro da Mina Velha`: nome, ofício e o lugar mais perto de onde a pessoa fica. */
function peopleIntros(): Intro[] {
  if (introCache) return introCache;
  introCache = npcs()
    .filter((n) => (INTRO_NPCS as readonly string[]).includes(n.id))
    .map((n) => {
      const home = PLACES.filter((q) => q.id !== "estrada").sort((a, b) => Math.hypot(a.x - n.x, a.z - n.z) - Math.hypot(b.x - n.x, b.z - n.z))[0];
      return { name: n.name, full: `${n.name}, ${n.title} ${PLACE_PREP[home.id]} ${home.name}` };
    });
  return introCache;
}

/** O que o `?` de uma marca de batedor é, pra legenda: o nome do lugar ou do achado; o marco só tem o tipo. */
const MARK_LABEL: Readonly<Record<WaymarkKind, string>> = { moledro: "moledro", menir: "menir", ruina: "ruína", estatua: "estátua", varal: "varal", cova: "cova" };
function scoutedName(sp: { kind: "place" | "find" | "mark"; id: string }): string {
  if (sp.kind === "place") return PLACES.find((q) => q.id === sp.id)?.name ?? MARKER_LABEL["?"];
  if (sp.kind === "find") return finds().find((f) => String(f.id) === sp.id)?.name ?? "achado";
  const m = WAYMARKS[Number(sp.id)];
  return m ? `marco (${MARK_LABEL[m.kind]})` : "marco";
}
/** Colunas da faixa da bússola e da legenda embaixo dela (a largura que o texto do HUD assume). */
const COMPASS_COLS = 61;
/** Quantos lugares já conhecidos a bússola mostra (os mais próximos). */
const COMPASS_KNOWN = 3;

function drawHud(): void {
  const p = game.player;
  const st = game.story;
  const markers: Marker[] = [];
  const known: { d: number; yaw: number; name: string }[] = [];
  let goalMark: Marker | null = null; // o `!` da missão, mesmo sem aparecer na faixa
  let objective = ""; // missão sem alvo no mundo: o texto dela vai na legenda
  if (game.zone !== "cripta") {
    for (const pl of PLACES) {
      if (pl.discover <= 0) continue;
      const d = Math.hypot(pl.x - p.pos.x, pl.z - p.pos.z);
      if (d < 12) continue;
      if (game.discovered.includes(pl.id)) known.push({ d, yaw: yawTo(p.pos.x, p.pos.z, pl.x, pl.z), name: pl.name });
      // lugar ainda não descoberto: sem nome (seria spoiler), a legenda diz só "lugar por descobrir"
      else if (d < 160) markers.push({ yaw: yawTo(p.pos.x, p.pos.z, pl.x, pl.z), glyph: "?", dist: d });
    }
    // lugar ou achado que uma marca de batedor revelou: `?` com o rumo certo, de qualquer distância (o lugar já em vista, acima, não repete)
    for (const sp of scoutedNow(game)) {
      const d = Math.hypot(sp.x - p.pos.x, sp.z - p.pos.z);
      if (d < 12 || (sp.kind === "place" && d < 160)) continue;
      markers.push({ yaw: yawTo(p.pos.x, p.pos.z, sp.x, sp.z), glyph: "?", name: scoutedName(sp), dist: d });
    }
    // dos lugares conhecidos, só os três mais perto: com todos, a faixa vira "o o o ! o" e não diz nada
    known.sort((a, b) => a.d - b.d);
    for (const k of known.slice(0, COMPASS_KNOWN)) markers.push({ yaw: k.yaw, glyph: "o", name: k.name, dist: k.d });
    if (game.sack) markers.push({ yaw: yawTo(p.pos.x, p.pos.z, game.sack.x, game.sack.z), glyph: "$", dist: Math.hypot(game.sack.x - p.pos.x, game.sack.z - p.pos.z) });
    // no duelo o `!` segue a cabeça do dragão (ele voa em volta: sem isso some do quadro e ninguém acha)
    const head = game.duel?.dragon.spine[0];
    const t = head ? { x: summit().x + head.x, z: summit().z + head.z, title: game.duel?.dragon.species.name ?? "" } : activeTarget();
    const td = t ? Math.hypot(t.x - p.pos.x, t.z - p.pos.z) : 0;
    // nome do `!`: o dragão no duelo; fora dele, o lugar ou a pessoa do destino (o título da missão só se não achar)
    if (t) {
      const name = game.duel ? t.title : targetName(t, spots(), t.title);
      goalMark = { yaw: yawTo(p.pos.x, p.pos.z, t.x, t.z), glyph: "!", pin: true, name: name || undefined, dist: td };
      // em cima do alvo (na fala, por exemplo) o `!` some da faixa, mas a legenda segue dizendo a missão
      if (td > 6) markers.push(goalMark);
    } else objective = journal(st).find((e) => !e.done)?.objective ?? "";
  }
  // três linhas: os rumos, os sinais (colados nas letras, "?E" parecia dúvida do jogo) e a legenda do sinal no centro
  // a legenda pode ter uma segunda linha (o `?` por extenso); o `?` de que ela fala sai entre colchetes na faixa
  const forCaption = goalMark && !markers.includes(goalMark) ? [...markers, goalMark] : markers;
  const caption = compassCaption(p.yaw, COMPASS_COLS, forCaption, undefined, objective)
    .split("\n")
    .map((l) => ` ${l} `)
    .join("\n");
  setText(compassEl, `<${compass(p.yaw, COMPASS_COLS, COMPASS_SPAN)}>\n ${compassMarks(p.yaw, COMPASS_COLS, COMPASS_SPAN, markers, compassFocus(p.yaw, forCaption, undefined, objective))} \n${caption}`);
  const where = game.zone === "cripta" ? "Túmulo de Ossofundo" : game.zone === "duelo" ? "Pico da Cinza" : game.at ? place(game.at).name : "Brumafria";
  setText(whereEl, game.zone === "cripta" ? where : `${where}\n${clockText(game.hours)} · ${dayPart(game.hours)}`);

  setText(questEl, questText());

  // as duas barras com o mesmo enchimento: `-` cheio se lia como barra vazia
  setText(vitalsEl, `VIDA   ${bar(p.hp / p.maxHp, 22, "=", " ")}\nFÔLEGO ${bar(p.stamina / p.maxStamina, 22, "=", " ")}`);
  const bow = game.duel ? game.duel.bow : game.combat.bow;
  const state = p.focus > 0 ? "FOCO" : bow.loaded ? "armada" : "recarregando";
  const ammo = game.zone === "duelo" ? "virotes sem fim (em brasa)" : `virotes ${st.items.virote}/${st.maxBolts}`;
  setText(bowEl, `${state}\n${ammo}\npoções ${st.items.pocao}/${st.maxFlasks} [Q]   ouro ${st.gold}`);
  bowEl.classList.toggle("focus", p.focus > 0);
  crossEl.classList.toggle("focus", p.focus > 0);
  // sem mirar o tiro sai com erro: a mira abre; com o botão direito ela fecha num ponto só
  setText(crossEl, aim || game.zone === "duelo" ? "+" : "- + -");

  // alvo: o dragão no duelo; fora dele, o último bicho ferido
  let boss = "";
  let enraged = false;
  if (game.duel) {
    const d = game.duel.dragon;
    const name = game.duel.round === 1 ? "DRAGÃO RUBRO" : `${d.species.name.toUpperCase()} · ${game.duel.round}º DA LINHAGEM`;
    boss = `${name}\n${bar(d.hp / d.maxHp, 40, "=", " ")}`;
    enraged = d.enraged;
  } else {
    // o guardião tem nome e barra como o dragão, assim que acorda ou se chega perto
    const g = game.zone === "cripta" ? game.combat.actors.find((x) => x.kind === "guardiao" && x.zone === "cripta" && x.state !== "dead") : undefined;
    const near = g && (g.state !== "idle" || Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z) < 22);
    if (g && near) boss = `${ACTOR.guardiao.name.toUpperCase()}\n${bar(g.hp / g.maxHp, 40, "=", " ")}`;
    else if (targetT > 0) {
      const a = game.combat.actors.find((x) => x.id === targetId);
      if (a && a.state !== "dead") boss = `${ACTOR[a.kind].name}\n${bar(a.hp / a.maxHp, 24, "=", " ")}`;
    }
  }
  // esmagão em preparo: a linha diz o que fazer e vem do ESTADO do golpe (não do evento, que só soa uma vez e some)
  const slam = game.duel ? undefined : game.combat.actors.find((x) => x.zone === game.zone && x.state === "windup" && x.blow === "esmagao" && x.blowR > 0);
  if (slam) boss = `${boss ? `${boss}\n` : ""}${slamLine(Math.hypot(slam.pos.x - p.pos.x, slam.pos.z - p.pos.z), slam.blowR)}`;
  setText(bossEl, boss);
  bossEl.classList.toggle("enraged", enraged || slam !== undefined);

  drawMark();

  const pr = game.prompt;
  setText(promptEl, pr && !modal() ? `[E] ${pr.label}` : "");

  drawPanels();
  snapHud();

  let msg = "";
  if (!demo) {
    if (!started) {
      // a abertura só ensina o que se usa no primeiro minuto; o resto das teclas mora na pausa
      msg =
        "B E S T E I R O\n\nas terras de brumafria\n\n" +
        "os dragões voltaram ao pico da cinza.\nvocê chega pela estrada do sul com uma besta (um arco de gatilho) e nada mais.\n" +
        "siga a estrada até a vila de Vau do Corvo e procure a anciã.\n\n" +
        "W A S D  andar      MOUSE  olhar      CLIQUE  atirar      E  falar e pegar\n" +
        "o sinal  !  na faixa do topo aponta pra onde ir      o  lugar que você já conhece\n" +
        "?  lugar ou achado que te indicaram e você ainda não viu\n" +
        "armada  a besta está pronta pra atirar (depois do tiro ela rearma sozinha)\n" +
        "virote  a flecha curta da besta      FÔLEGO  gasta ao correr e esquivar\n\n" +
        (loaded ? "[ clique para continuar ]      DELETE  apaga o jogo salvo e recomeça" : "[ clique para começar ]") +
        "\n\nas outras teclas aparecem ao pausar (ESC)";
    } else if (!locked())
      msg =
        "PAUSADO\n\no jogo foi salvo.\n\n" +
        "W A S D  andar            MOUSE  olhar            ESPAÇO  pular\n" +
        "CLIQUE  atirar            BOTÃO DIREITO  mirar    SHIFT  esquivar\n" +
        "E  falar, abrir, pegar    Q  beber poção          T  esperar uma hora\n" +
        "J  diário    I  bolsa     M  mapa\n" +
        "P  trocar as cores    - e =  letra menor ou maior    U  som\n\n" +
        "na faixa do topo:  !  seu objetivo   ?  indicado, ainda não visto   o  lugar que você já conhece\n\n" +
        "[ clique para voltar ]";
  }
  setText(msgEl, msg);
}

// ---- eventos → som, avisos --------------------------------------------------------
function storyToast(e: StoryEvent): void {
  switch (e.type) {
    case "quest":
      toast(`${e.done ? "MISSÃO CUMPRIDA" : "MISSÃO"} · ${e.title}\n${e.text}`, true);
      sfx.play({ type: "round" });
      save();
      break;
    case "item":
      toast(`${e.n > 0 ? "+" : ""}${e.n} ${ITEMS[e.item].name.toLowerCase()}`);
      break;
    case "gold":
      toast(`${e.n > 0 ? "+" : ""}${e.n} ouro`);
      break;
    case "level":
      banner(`NÍVEL ${e.level}`);
      break;
    case "toast":
      toast(e.text);
      break;
    case "xp":
      break;
  }
}

let duelEvents: GameEvent[] = [];

function react(e: WorldEvent): void {
  switch (e.type) {
    case "discover":
      banner(`DESCOBERTO · ${place(e.place).name}`);
      sfx.play({ type: "round" });
      save();
      break;
    case "found":
      banner(`ACHADO · ${e.find.name}`);
      sfx.play({ type: "round" });
      save();
      break;
    case "jump":
    case "land":
    case "dash":
    case "drink":
    case "healed":
    case "perfect":
      sfx.play({ type: e.type });
      if (e.type === "perfect") floatText({ x: game.player.pos.x, y: game.player.pos.y + 1.2, z: game.player.pos.z }, "ESQUIVA PERFEITA", "perfect");
      break;
    case "hurt":
      sfx.play({ type: "hurt", dmg: e.dmg });
      break;
    case "died":
      sfx.play({ type: "lost" });
      panel = "none";
      break;
    case "zone":
      fadeT = 0.9;
      break;
    case "duelStart":
      banner(game.duel && game.duel.round > 1 ? "O PRÓXIMO DA LINHAGEM" : "O DRAGÃO RUBRO DESCE");
      sfx.play({ type: "roar" });
      break;
    case "duelEnd":
      save();
      break;
    case "story":
      storyToast(e.e);
      break;
    case "toast":
      toast(e.text);
      break;
    case "prize":
      banner(e.name.toUpperCase());
      toast(e.text);
      sfx.play({ type: "round" });
      save();
      break;
    case "duel":
      duelEvents.push(e.e);
      sfx.play(e.e);
      if (e.e.type === "hit") {
        floatText(e.e.pos, String(e.e.dmg), e.e.crit ? "crit" : "");
        crossEl.classList.add("hit");
        window.setTimeout(() => crossEl.classList.remove("hit"), 90);
      } else if (e.e.type === "won") banner("O DRAGÃO CAIU");
      break;
    case "combat": {
      const c = e.e;
      if (c.type === "shot") sfx.play({ type: "shot", focus: c.focus });
      else if (c.type === "windup") {
        // o esmagão pega tudo em volta: avisa por escrito e por som (o anel no chão é do desenho)
        if (c.blow === "esmagao") {
          banner("O GUARDIÃO ERGUE A MAÇA · SAIA DO ANEL VERMELHO");
          sfx.play({ type: "roar" });
        }
      }
      else if (c.type === "reloaded") sfx.play({ type: "reloaded" });
      else if (c.type === "howl") {
        // a matilha começou a caçar de longe: som com lado e uma linha curta com a seta relativa ao olhar (dia e noite iguais)
        const me = { x: game.player.pos.x, z: game.player.pos.z };
        const mix = howlMix(me, game.player.yaw, c.pos);
        sfx.howl(mix.pan, mix.gain);
        toast(howlLine(me, game.player.yaw, c.pos), false, true);
      }
      else if (c.type === "growl") {
        // a caça começou de perto: rosnado com lado; a linha só sai se o lobo não está à frente (na frente já se vê)
        const me = { x: game.player.pos.x, z: game.player.pos.z };
        const mix = growlMix(me, game.player.yaw, c.pos);
        sfx.growl(mix.pan, mix.gain);
        const line = growlLine(me, game.player.yaw, c.pos);
        if (line) toast(line, false, true);
      }
      else if (c.type === "noAmmo") toast("aljava vazia. o ferreiro de Vau do Corvo vende virotes.");
      else if (c.type === "hit") {
        sfx.play({ type: "hit", pos: c.pos, dmg: c.dmg, crit: c.crit });
        floatText(c.pos, String(c.dmg), c.crit ? "crit" : "");
        targetId = c.id;
        targetT = 5;
        crossEl.classList.add("hit");
        window.setTimeout(() => crossEl.classList.remove("hit"), 90);
      } else if (c.type === "kill") {
        toast(`abateu: ${ACTOR[c.kind].name}`);
        targetT = 0;
      } else if (c.type === "boltPickup") toast(`+${c.n} virote${c.n > 1 ? "s" : ""} recolhido${c.n > 1 ? "s" : ""}`);
      break;
    }
    case "enter":
    case "splash":
    case "respawn":
      break;
  }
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
  duelEvents = [];
  // `?talk=`: abre a conversa sozinho assim que o personagem estiver ao alcance (print)
  if (talkNpc && !autoTalked && game.prompt?.kind === "npc") {
    autoTalked = true;
    doInteract();
  }
  // `?duel`: acorda o dragão assim que o braseiro do cume estiver ao alcance (print)
  if (autoDuel && game.prompt?.kind === "brazier") {
    autoDuel = false;
    doInteract();
  }
  if (running() && !modal()) {
    acc += real;
    while (acc >= STEP) {
      stepOverworld(game, readInput(), STEP);
      drain();
      acc -= STEP;
      if (modal()) {
        // abriu conversa, nível ou morte no meio do quadro: o mundo para aqui
        acc = 0;
        fire = false;
        aim = false;
        break;
      }
    }
    targetT = Math.max(0, targetT - real);
    saveT += real;
    if (saveT > 45 && game.zone === "mundo" && !nearThreat(game)) {
      saveT = 0;
      save();
    }
  } else {
    // parado (título, pausa, painel): o olhar ainda vale, pra câmera não ficar torta
    game.player.yaw = yaw;
    game.player.pitch = pitch;
    dashQueued = false;
    healQueued = false;
  }
  fadeT = Math.max(0, fadeT - real);
  view.render(game, real, aim && !modal(), Math.min(1, fadeT), duelEvents);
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
