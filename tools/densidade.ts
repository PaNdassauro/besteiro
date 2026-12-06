// Quão denso é o vale: `npx -y tsx tools/densidade.ts`. Os mesmos números que `src/lib/density.test.ts` trava.
import { BLIND_BANDS, blindByBand, densityReport, namedReport, payingSigns, payoffReport, RING_SIGN_RANGE, signs, things, visibleReport } from "../src/lib/density";
import { waterLevel } from "../src/lib/world/field";
import { PLACES, place } from "../src/lib/world/layout";
import { FOREST_MAX, FOREST_MAX_OLD } from "../src/lib/world/signReach";
import { matas } from "../src/lib/world/matas";
import { SCENERY } from "../src/lib/world/scenery";
import { WAYMARKS } from "../src/lib/world/sites";
import { trailMeters, trails } from "../src/lib/world/trails";

const r = densityReport();
const by: Record<string, number> = {};
for (const t of things()) by[t.type] = (by[t.type] ?? 0) + 1;
console.log("CENÁRIO (tudo o que existe, peça de construção inclusa)");
console.log(`pisável: ${r.walkableHa.toFixed(1)} ha · plantas e pedras: ${r.propsPerHa.toFixed(0)} por ha`);
console.log(`coisas: ${r.things}  ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
console.log(`distância até a coisa mais próxima: mediana ${r.median.toFixed(0)} m · p90 ${r.p90.toFixed(0)} m · máxima ${r.max.toFixed(0)} m`);
console.log(`buracos (> 80 m de tudo): ${r.holes.length}  ${r.holes.map((h) => `${h.x},${h.z} (${h.d.toFixed(0)})`).join("  ")}`);

const p = payoffReport();
console.log("\nPAGA (só o que se interage e rende algo)");
console.log(`pontos: ${p.count}  ${Object.entries(p.byType).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
console.log(`distância até o ponto que paga mais próximo: mediana ${p.median.toFixed(0)} m · p90 ${p.p90.toFixed(0)} m · máxima ${p.max.toFixed(0)} m`);
console.log(`buracos (> 75 m de qualquer ponto que paga): ${p.holes.length}  ${p.holes.map((h) => `${h.x},${h.z} (${h.d.toFixed(0)})`).join("  ")}`);

const n = namedReport();
console.log("\nCOM NOME (lugar, achado, santuário, marco e miúdo com texto próprio; sem bicho nem gente)");
console.log(`pontos: ${n.count}  ${Object.entries(n.byType).filter(([, c]) => c > 0).map(([k, c]) => `${k} ${c}`).join(" · ")}`);
console.log(`distância até o ponto com nome mais próximo: mediana ${n.median.toFixed(0)} m · p90 ${n.p90.toFixed(0)} m · máxima ${n.max.toFixed(0)} m`);
console.log(`buracos (> 75 m de qualquer ponto com nome): ${n.holes.length}  ${n.holes.map((h) => `${h.x},${h.z} (${h.d.toFixed(0)})`).join("  ")}`);

const fmt = (d: number): string => (Number.isFinite(d) ? `${d.toFixed(0)} m` : "nada");
const v = visibleReport();
console.log(`\nSE VÊ (só sinal FIXO: sem bicho nem gente, com trilhas (8 m), faróis e cenário alto; olho a 1,7 m, relevo e no máximo ${FOREST_MAX} m de mata densa abaixo da copa)`);
console.log(`sinais: ${v.count} · distância até o sinal visível mais próximo: mediana ${fmt(v.median)} · p90 ${fmt(v.p90)} · máxima (onde se vê algo) ${fmt(v.max)}`);
console.log(`sem nada à vista: ${(v.nothing * 100).toFixed(1)}% dos pontos · buracos (nada à vista ou > 75 m): ${v.holes.length}`);
console.log(`  em aberto ${(v.nothingOpen * 100).toFixed(2)}% · na mata densa ${(v.nothingForest * 100).toFixed(2)}% · de um ponto sem nada até ver algo se anda: mediana ${v.walkToSee.median.toFixed(0)} m · p90 ${v.walkToSee.p90.toFixed(0)} m · máx ${v.walkToSee.max.toFixed(0)} m`);
console.log(`piores 15: ${v.holes.slice(0, 15).map((h) => `${h.x},${h.z} (${Number.isFinite(h.d) ? h.d.toFixed(0) : "nada"})`).join("  ")}`);
// os "piores" saem empatados em "nada" e a ordem do empate é a da varredura (x crescente): daí o oeste parecer o único buraco. A contagem por faixa de x mostra onde o nada de fato está.
const bandLabel = BLIND_BANDS.map(([a, b]) => `${a}..${b}`).join(" | ");
{
  const b = blindByBand(v);
  console.log(`pontos sem nada por faixa de x (${bandLabel}): ${b.bands.join(" | ")} · total ${b.total}`);
  // o que sobra de cego e achado miúdo não tapa: d'água (o lago), na área aplainada de um lugar (o Vau) ou a menos de 60 m do cume (a encosta do pico)
  const pico = place("pico");
  const blind = v.holes.filter((h) => !Number.isFinite(h.d));
  const dagua = blind.filter((h) => waterLevel(h.x, h.z) !== null).length;
  const lugar = blind.filter((h) => waterLevel(h.x, h.z) === null && PLACES.some((q) => q.r > 0 && Math.hypot(h.x - q.x, h.z - q.z) < q.r)).length;
  const cume = blind.filter((h) => waterLevel(h.x, h.z) === null && Math.hypot(h.x - pico.x, h.z - pico.z) < 60 && !PLACES.some((q) => q.r > 0 && q.id !== "pico" && Math.hypot(h.x - q.x, h.z - q.z) < q.r)).length;
  console.log(`  desses ${b.total}: ${dagua} d'água, ${lugar} em área de lugar, ${cume} a menos de 60 m do cume (onde achado miúdo não pode ficar); o resto, ${b.total - dagua - lugar - cume}, é terreno`);
}
const sem = visibleReport(75, signs(false, false));
console.log(`sem trilhas, faróis nem cenário: mediana ${fmt(sem.median)} · p90 ${fmt(sem.p90)} · sem nada à vista ${(sem.nothing * 100).toFixed(1)}% (em aberto ${(sem.nothingOpen * 100).toFixed(2)}%, na mata ${(sem.nothingForest * 100).toFixed(2)}%)`);
// a trilha é sinal rasteiro: quem não a vê no chão não tem nada. Esta linha diz quanto do vale depende só dela
const semTrilha = visibleReport(75, signs().filter((g) => g.type !== "trilha"));
console.log(`sem trilhas (com faróis e cenário): mediana ${fmt(semTrilha.median)} · p90 ${fmt(semTrilha.p90)} · sem nada à vista ${(semTrilha.nothing * 100).toFixed(1)}% (em aberto ${(semTrilha.nothingOpen * 100).toFixed(2)}%, na mata ${(semTrilha.nothingForest * 100).toFixed(2)}%)`);
// o corte do crítico (rodada 14): só o que paga ou tem nome, sem trilhas e sem as coisas de mata que só se veem
{
  const pay = visibleReport(75, payingSigns());
  const b = blindByBand(pay);
  console.log(`SÓ O QUE PAGA OU TEM NOME (sem trilhas e sem coisas de mata; com faróis e cenário): ${(pay.nothing * 100).toFixed(1)}% sem nada à vista (em aberto ${(pay.nothingOpen * 100).toFixed(2)}%, na mata ${(pay.nothingForest * 100).toFixed(2)}%) · mediana ${fmt(pay.median)} · p90 ${fmt(pay.p90)}`);
  console.log(`  cegos por faixa de x (${bandLabel}): ${b.bands.join(" | ")} · total ${b.total}`);
}
// A RÉGUA HONESTA (rodada 16): o portal lê a 36 m e as 16 pedras do cume "contavam como 16 sinais". Três contagens de pontos cegos por faixa de x, em dois cortes:
// com tudo, SEM o cume inteiro, e só o que paga ou tem nome, com e sem o cume. Metas do Ragnar sem o cume: ≤ 8 por faixa e ≤ 25 no total; só o que paga, ≤ 10 por faixa e ≤ 50.
{
  const cut = (nome: string, list: Parameters<typeof visibleReport>[1], porFaixa: number, total: number): void => {
    const r = visibleReport(75, list);
    const b = blindByBand(r);
    const ok = b.bands.every((n) => n <= porFaixa) && b.total <= total;
    console.log(`  ${nome.padEnd(34)} sinais ${String(r.count).padStart(4)} · mediana ${fmt(r.median)} · p90 ${fmt(r.p90)} · sem nada ${(r.nothing * 100).toFixed(2)}% · cegos ${b.bands.join(" · ")} = ${b.total}  (meta ≤ ${porFaixa}/faixa e ≤ ${total}: ${ok ? "ATINGIDA" : "NÃO ATINGIDA"})`);
  };
  const all = signs();
  const paying = payingSigns();
  const semCume = (l: typeof all): typeof all => l.filter((g) => g.type !== "cume");
  console.log(`\nA RÉGUA HONESTA (portal do cume a ${RING_SIGN_RANGE.portal} m; faixas ${bandLabel})`);
  cut("com tudo", all, 8, 25);
  cut("SEM o cume inteiro", semCume(all), 8, 25);
  cut("só o que paga ou tem nome", paying, 10, 50);
  cut("só o que paga ou tem nome, sem o cume", semCume(paying), 10, 50);
  const aindaCegos = visibleReport(75, semCume(all)).holes.filter((h) => !Number.isFinite(h.d));
  console.log(`  cegos que sobram sem o cume (${aindaCegos.length}): ${aindaCegos.map((h) => `${h.x},${h.z}`).join("  ")}`);
}
console.log(`cenário alto: ${SCENERY.map((c) => `${c.kind} ${c.x},${c.z}`).join(" · ")}`);
{
  const by: Record<string, number> = {};
  for (const m of matas()) by[m.kind] = (by[m.kind] ?? 0) + 1;
  console.log(`coisas de mata (só se veem, sinal fixo de 12 m): ${matas().length} · ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(" · ")}`);
}
console.log(`trilhas: ${trails().length} (${trailMeters().toFixed(0)} m) · faróis: ${WAYMARKS.filter((m) => m.beacon).map((m) => `${m.beacon} ${m.x},${m.z}`).join(" · ")}`);
const o = visibleReport(75, signs(true), FOREST_MAX_OLD);
console.log(`medida antiga (com bicho e gente, mata de ${FOREST_MAX_OLD} m): mediana ${fmt(o.median)} · p90 ${fmt(o.p90)} · máxima ${fmt(o.max)} · sem nada à vista ${(o.nothing * 100).toFixed(1)}%`);
