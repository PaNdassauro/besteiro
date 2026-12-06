// Escolhe os pontos de passagem das trilhas (`TRAIL_VIAS` em src/lib/world/trails.ts): `npx -y tsx tools/trilhas.ts [metros de trilha no total]`.
// Parte da rede sem vias e dos pontos de mata densa onde a medida do que se vê (`visibleReport`) não mostra nada;
// o planejador pega, a cada passo, a trilha que cobre mais pontos cegos por metro. Cole a saída em TRAIL_VIAS.
import { visibleReport } from "../src/lib/density";
import { field, sample } from "../src/lib/world/field";
import { FOREST_DENSE } from "../src/lib/world/signReach";
import { planTrailVias, trailMeters, trails, TRAIL_VIAS } from "../src/lib/world/trails";

const total = Number(process.argv[2] ?? 2290);
if (TRAIL_VIAS.length > 0) console.error(`aviso: TRAIL_VIAS já tem ${TRAIL_VIAS.length} pontos; o planejador parte de ZERO vias, esvazie a lista pra comparar`);
const before = visibleReport();
const blind = before.holes.filter((h) => !Number.isFinite(h.d) && sample(field().forest, h.x, h.z) > FOREST_DENSE);
console.error(`rede: ${trailMeters().toFixed(0)} m em ${trails().length} trilhas; mata densa sem nada à vista: ${blind.length} pontos`);
const vias = planTrailVias(blind, Math.max(0, total - trailMeters()));
console.log(`export const TRAIL_VIAS: readonly (readonly TrailPt[])[] = [\n${vias.map((c) => `  [${c.map((p) => `{ x: ${p.x}, z: ${p.z} }`).join(", ")}],`).join("\n")}\n];`);
console.error(`${vias.length} vias`);
