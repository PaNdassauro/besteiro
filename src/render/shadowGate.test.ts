import { describe, expect, it } from "vitest";
import { DAY_SECONDS, sunDir } from "../lib/daylight";
import { lightHours, newShadowInput, ShadowGate, SHADOW_MOVING_PERIOD, SHADOW_SUN_DEG } from "./shadowGate";

const rad = (d: number): number => (d * Math.PI) / 180;

describe("ShadowGate", () => {
  const base = () => ({ ...newShadowInput(), on: true, sx: 0.5, sy: 0.7, sz: 0.5 });

  it("desenha no primeiro quadro e depois fica quieto com tudo parado", () => {
    const g = new ShadowGate();
    const i = base();
    expect(g.due(i, 0)).toBe(true);
    for (let t = 1; t <= 600; t++) expect(g.due(i, t / 60)).toBe(false);
  });

  it("célula do foco trocada, zona (época) trocada ou mapa desligado e religado redesenham", () => {
    const g = new ShadowGate();
    const i = base();
    g.due(i, 0);
    i.ka += 1;
    expect(g.due(i, 0.1)).toBe(true);
    expect(g.due(i, 0.2)).toBe(false);
    i.epoch++;
    expect(g.due(i, 0.3)).toBe(true);
    expect(g.due(i, 0.4)).toBe(false);
    i.on = false;
    expect(g.due(i, 0.5)).toBe(false); // de noite não há o que desenhar
    i.on = true;
    expect(g.due(i, 0.6)).toBe(true); // o mapa guardado é de antes: refaz
  });

  it("o sol só refaz o mapa depois de girar o limiar, medido desde o último desenho", () => {
    const g = new ShadowGate();
    const i = base();
    g.due(i, 0);
    const a0 = Math.atan2(i.sy, i.sx);
    const len = Math.hypot(i.sx, i.sy);
    const tilt = (deg: number): void => {
      i.sx = Math.cos(a0 + rad(deg)) * len;
      i.sy = Math.sin(a0 + rad(deg)) * len;
    };
    tilt(SHADOW_SUN_DEG * 0.6);
    expect(g.due(i, 0.1)).toBe(false);
    tilt(SHADOW_SUN_DEG * 1.2); // a deriva acumula: passou do limiar em relação ao último desenho
    expect(g.due(i, 0.2)).toBe(true);
    expect(g.due(i, 0.3)).toBe(false);
    i.sx *= 5; // o comprimento do vetor não importa, só a direção
    i.sy *= 5;
    i.sz *= 5;
    expect(g.due(i, 0.4)).toBe(false);
  });

  it("com bicho se mexendo redesenha em ritmo fixo e, ao parar, uma última vez", () => {
    const g = new ShadowGate();
    const i = base();
    g.due(i, 0);
    i.moving = true;
    let n = 0;
    const dt = 1 / 60;
    let t = dt;
    for (; t < 2; t += dt) if (g.due(i, t)) n++;
    // ~ 2 s / 0,25 s, com folga pra arredondamento do passo
    expect(n).toBeGreaterThanOrEqual(Math.floor(2 / SHADOW_MOVING_PERIOD) - 1);
    expect(n).toBeLessThanOrEqual(Math.ceil(2 / SHADOW_MOVING_PERIOD));
    i.moving = false;
    expect(g.due(i, t)).toBe(true);
    for (let k = 1; k < 120; k++) expect(g.due(i, t + k * dt)).toBe(false);
  });

  it("com o relógio do jogo correndo e o jogador parado, o sol em degraus refaz o mapa poucas vezes por minuto", () => {
    // um minuto de jogo a 60 quadros por segundo, ao meio-dia; a luz usa lightHours (degrau de ~1°)
    const run = (stepped: boolean): number => {
      const g = new ShadowGate();
      const i = { ...newShadowInput(), on: true };
      let n = 0;
      for (let f = 0; f < 3600; f++) {
        const t = f / 60;
        const hours = 12 + (t / DAY_SECONDS) * 24;
        const d = sunDir(stepped ? lightHours(hours) : hours);
        i.sx = d.x;
        i.sy = Math.max(0.05, d.y);
        i.sz = d.z;
        if (g.due(i, t)) n++;
      }
      return n;
    };
    const smooth = run(false);
    const stepped = run(true);
    expect(smooth).toBeGreaterThan(100); // o defeito: o sol contínuo passa do limiar várias vezes por segundo
    expect(stepped).toBeLessThanOrEqual(26); // 60 s ÷ ~2,7 s por degrau, mais o primeiro quadro
  });
});
