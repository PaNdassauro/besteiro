// Quão denso é o vale: `npx -y tsx tools/densidade.ts`. Os mesmos números que `src/lib/density.test.ts` trava.
import { densityReport, payoffReport, things } from "../src/lib/density";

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
