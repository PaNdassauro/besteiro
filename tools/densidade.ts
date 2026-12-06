// Quão denso é o vale: `npx -y tsx tools/densidade.ts`. Os mesmos números que `src/lib/density.test.ts` trava.
import { densityReport, namedReport, payoffReport, things, visibleReport } from "../src/lib/density";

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

const v = visibleReport();
const fmt = (d: number): string => (Number.isFinite(d) ? `${d.toFixed(0)} m` : "nada");
console.log("\nSE VÊ (sinal visível: alcance, relevo e no máximo ~25 m de mata densa no caminho; olho a 1,7 m)");
console.log(`sinais: ${v.count} · distância até o sinal visível mais próximo: mediana ${fmt(v.median)} · p90 ${fmt(v.p90)} · máxima (onde se vê algo) ${fmt(v.max)}`);
console.log(`sem nada à vista: ${(v.nothing * 100).toFixed(1)}% dos pontos · buracos (nada à vista ou > 75 m): ${v.holes.length}`);
console.log(`piores 15: ${v.holes.slice(0, 15).map((h) => `${h.x},${h.z} (${Number.isFinite(h.d) ? h.d.toFixed(0) : "nada"})`).join("  ")}`);
