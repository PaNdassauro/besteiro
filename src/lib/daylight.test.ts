import { describe, expect, it } from "vitest";
import { AMBIENT_LIGHT, DAY_PART, dayK, dayPart, flatLight, GROUND_LIFT, groundLift, LIGHT_MIN_Y, lightDir, SHADOW_SUN, shadowK, sunDir } from "./daylight";

describe("luz do dia", () => {
  it("o sol nasce às 6, está alto ao meio-dia e se põe às 18", () => {
    expect(sunDir(6).y).toBeCloseTo(0, 5);
    expect(sunDir(12).y).toBeGreaterThan(0.85);
    expect(sunDir(18).y).toBeCloseTo(0, 5);
    expect(dayK(12)).toBe(1);
    expect(dayK(0)).toBe(0);
  });

  it("a luz no chão plano cai com o sol: 12 h > 15 h > 17h12 > 17h30 > noite", () => {
    const at = [12, 15, 17.2, 17.5, 23].map(flatLight);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeLessThan(at[i - 1]);
    // com a luz presa em LIGHT_MIN_Y, o chão plano não escurece enquanto o dia está inteiro: quem escurece é o
    // crepúsculo (dayK), não o ângulo do sol
    expect(flatLight(16.5)).toBeCloseTo(flatLight(15), 9);
    expect(flatLight(7.5)).toBeCloseTo(flatLight(15), 9);
    expect(flatLight(23)).toBeCloseTo(AMBIENT_LIGHT.night, 5);
  });
});

describe("a luz não desce com o sol até o chão (lightDir)", () => {
  it("com o sol alto é o próprio sol; com ele baixo, mesma direção no chão e altura presa", () => {
    for (const h of [11, 12, 13]) expect(lightDir(h)).toEqual(sunDir(h));
    for (const h of [6.2, 7, 7.5, 9, 15, 16.5, 17, 17.8]) {
      const s = sunDir(h);
      const l = lightDir(h);
      expect(l.y, `${h} h`).toBeCloseTo(LIGHT_MIN_Y, 6);
      expect(Math.hypot(l.x, l.y, l.z)).toBeCloseTo(1, 6);
      // mesmo rumo no chão: a sombra aponta pro mesmo lado, só é mais curta
      expect(Math.atan2(l.z, l.x)).toBeCloseTo(Math.atan2(s.z, s.x), 6);
    }
  });

  it("a sombra de um pinheiro de 12 m nunca passa de 10 m (menos que o vão entre árvores da mata densa cobre), e não há pulo ao cruzar o limite", () => {
    for (let h = 6; h <= 18; h += 0.05) {
      const l = lightDir(h);
      expect((12 * Math.hypot(l.x, l.z)) / l.y, `${h.toFixed(2)} h`).toBeLessThan(10);
    }
    let last = lightDir(12).y;
    for (let h = 12; h <= 17; h += 0.05) {
      const y = lightDir(h).y;
      expect(Math.abs(y - last)).toBeLessThan(0.02);
      last = y;
    }
  });
});

describe("compensação do chão com o sol baixo (groundLift)", () => {
  it("com o dia inteiro não mexe em nada (das 7h30 às 16h30: a luz presa já segura o chão)", () => {
    for (let h = 7.5; h <= 16.5; h += 0.5) expect(groundLift(h), `${h} h`).toBe(1);
  });

  it("no fim da tarde sobe sem pular e nunca passa do teto; de manhã é o espelho", () => {
    let last = 1;
    for (let h = 15; h <= 17.5; h += 0.25) {
      const k = groundLift(h);
      expect(k, `${h} h`).toBeGreaterThanOrEqual(last);
      expect(k).toBeLessThanOrEqual(GROUND_LIFT.cap);
      expect(k - last).toBeLessThan(0.2);
      last = k;
    }
    expect(groundLift(17.5)).toBeGreaterThan(1.15);
    expect(groundLift(6.5)).toBeCloseTo(groundLift(17.5), 5);
  });

  it("às 16h30 o chão ao sol tem a luz das 15 h: segue papel", () => {
    expect(flatLight(16.5) * groundLift(16.5)).toBeCloseTo(flatLight(GROUND_LIFT.ref), 5);
  });

  it("a sombra segue tinta: ambiente × teto fica abaixo da luz das 16h30, que sem compensação já era tinta", () => {
    expect((AMBIENT_LIGHT.night + AMBIENT_LIGHT.day) * GROUND_LIFT.cap).toBeLessThan(flatLight(16.5));
  });

  it("de noite não há compensação, e ela some junto com o dia (sem degrau no pôr do sol)", () => {
    for (const h of [0, 3, 19, 22]) expect(groundLift(h)).toBe(1);
    let last = groundLift(17.4);
    for (let h = 17.5; h <= 19; h += 0.1) {
      const k = groundLift(h);
      expect(Math.abs(k - last), `${h.toFixed(1)} h`).toBeLessThan(0.25);
      last = k;
    }
    expect(last).toBe(1);
  });

  it("sombra projetada só com o disco do sol acima do horizonte: no crepúsculo o céu ilumina, sem sombra de sol posto", () => {
    expect(shadowK(12)).toBe(1);
    expect(shadowK(0)).toBe(0);
    // acha uma hora da tarde com o sol já posto e o dia ainda aceso: é aí que a sombra ficava
    let found = 0;
    let last = 1;
    for (let h = 12; h <= 24; h += 0.05) {
      const k = shadowK(h);
      expect(k).toBeLessThanOrEqual(last + 1e-9); // de tarde só desce
      last = k;
      if (sunDir(h).y < 0 && dayK(h) > 0.02) {
        expect(k).toBe(0);
        found++;
      }
    }
    expect(found).toBeGreaterThan(0);
    // e com o sol ainda claramente no céu a sombra é inteira
    for (let h = 9; h <= 15; h += 0.5) expect(shadowK(h)).toBe(1);
    expect(SHADOW_SUN.to).toBeLessThan(LIGHT_MIN_Y);
  });
});

describe("o nome da parte do dia acompanha o céu", () => {
  it("só é crepúsculo com o disco do sol posto; com o sol alto no fim do dia é fim de tarde", () => {
    expect(dayPart(11)).toBe("manhã");
    expect(dayPart(15)).toBe("tarde");
    expect(dayPart(17.2)).toBe("fim de tarde"); // o print 55 dizia crepúsculo com o céu claro
    expect(dayPart(18.2)).toBe("crepúsculo");
    expect(dayPart(23)).toBe("noite");
    expect(dayPart(-1)).toBe("noite");
    expect(dayPart(27)).toBe("madrugada");
    for (let h = 0; h < 24; h += 0.05) {
      if (dayPart(h) === "crepúsculo") expect(sunDir(h).y, `h=${h}`).toBeLessThanOrEqual(1e-6);
      if (dayPart(h) === "noite" || dayPart(h) === "madrugada") expect(sunDir(h).y, `h=${h}`).toBeLessThan(0);
    }
    expect(sunDir(DAY_PART.crepusculo).y).toBeCloseTo(0, 5);
  });
});
