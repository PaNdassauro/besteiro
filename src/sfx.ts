import type { GameEvent } from "./lib/game";

/** Efeitos sintetizados na hora (WebAudio): nenhum arquivo de som. */
export class Sfx {
  private ctx: AudioContext | null = null;
  muted = false;

  /** Navegadores só liberam áudio depois de um gesto do usuário. */
  unlock(): void {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
  }

  private tone(from: number, to: number, dur: number, type: OscillatorType, vol: number): void {
    const c = this.ctx;
    if (!c || this.muted) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur);
  }

  private noise(dur: number, vol: number, cutoff: number): void {
    const c = this.ctx;
    if (!c || this.muted) return;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(c.destination);
    src.start();
  }

  /**
   * O uivo da matilha: um tom grave que sobe e desce devagar (~1,2 s), com um fiapo de oitava acima. Dia e noite iguais.
   * `pan`: -1 esquerda .. 1 direita; `gain` (0..1) abaixa o conjunto (atrás de quem ouve, mais baixo e no centro).
   * Sem contexto de áudio (ou sem panner no navegador) não quebra: toca no centro ou não toca.
   */
  howl(pan = 0, gain = 1): void {
    const c = this.ctx;
    if (!c || this.muted) return;
    const out = c.createGain();
    out.gain.value = Math.max(0, Math.min(1, gain));
    if (typeof c.createStereoPanner === "function") {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p).connect(c.destination);
    } else out.connect(c.destination);
    const t = c.currentTime;
    const dur = 1.2;
    for (const [mul, vol] of [[1, 0.22], [2, 0.05]] as const) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(120 * mul, t);
      o.frequency.exponentialRampToValueAtTime(230 * mul, t + dur * 0.45);
      o.frequency.exponentialRampToValueAtTime(150 * mul, t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur);
    }
  }

  /**
   * O rosnado: a caça que começa de perto. Serra grave e curta (~0,45 s) com tremor rápido; mesmo `pan` e `gain` do uivo.
   */
  growl(pan = 0, gain = 1): void {
    const c = this.ctx;
    if (!c || this.muted) return;
    const out = c.createGain();
    out.gain.value = Math.max(0, Math.min(1, gain));
    if (typeof c.createStereoPanner === "function") {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p).connect(c.destination);
    } else out.connect(c.destination);
    const t = c.currentTime;
    const dur = 0.45;
    const o = c.createOscillator();
    const g = c.createGain();
    const trem = c.createOscillator();
    const tremG = c.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(78, t);
    o.frequency.exponentialRampToValueAtTime(58, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    trem.frequency.value = 28;
    tremG.gain.value = 0.07;
    trem.connect(tremG).connect(g.gain);
    o.connect(g).connect(out);
    o.start(t);
    trem.start(t);
    o.stop(t + dur);
    trem.stop(t + dur);
  }

  play(e: GameEvent): void {
    switch (e.type) {
      case "shot":
        this.noise(0.08, 0.35, 3000);
        this.tone(e.focus ? 440 : 220, 70, e.focus ? 0.3 : 0.12, "triangle", e.focus ? 0.45 : 0.3);
        break;
      case "perfect":
        this.tone(660, 1320, 0.35, "sine", 0.3);
        this.tone(990, 1980, 0.35, "sine", 0.15);
        break;
      case "drink":
        [0, 110, 220].forEach((ms) => setTimeout(() => this.tone(300, 180, 0.09, "sine", 0.18), ms));
        break;
      case "healed":
        this.tone(440, 880, 0.3, "triangle", 0.2);
        break;
      case "round":
        this.tone(110, 55, 1.0, "sawtooth", 0.3);
        this.tone(220, 330, 0.6, "triangle", 0.15);
        break;
      case "reloaded":
        this.tone(900, 1300, 0.04, "square", 0.06);
        break;
      case "hit":
        this.tone(e.crit ? 1300 : 700, e.crit ? 500 : 300, e.crit ? 0.16 : 0.08, "square", e.crit ? 0.16 : 0.1);
        break;
      case "hurt":
        this.noise(0.25, 0.5, 700);
        this.tone(160, 50, 0.25, "sawtooth", 0.25);
        break;
      case "dash":
        this.noise(0.15, 0.2, 1800);
        break;
      case "fire":
        this.noise(0.12, 0.08, 500);
        break;
      case "snap":
        // a segunda deixa: estalo seco e agudo, que não se confunde com o rugido do aviso
        this.noise(0.05, 0.4, 2600);
        this.tone(1500, 500, 0.07, "square", 0.16);
        break;
      case "roar":
        this.tone(140, 55, 0.8, "sawtooth", 0.3);
        this.noise(0.8, 0.25, 400);
        break;
      case "enrage":
        this.tone(90, 240, 1.2, "sawtooth", 0.35);
        this.noise(1.2, 0.3, 600);
        break;
      case "slam":
        this.tone(90, 28, 0.6, "sine", 0.7);
        this.noise(0.5, 0.5, 300);
        break;
      case "won":
        [392, 523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, f, 0.3, "triangle", 0.2), i * 140));
        break;
      case "lost":
        this.tone(220, 40, 1.4, "sawtooth", 0.3);
        break;
      case "jump":
        break;
    }
  }
}
