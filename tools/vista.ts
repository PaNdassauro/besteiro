// Ponto de vista jogável pra print: sem copa em cima da câmera nem tronco no caminho até o alvo.
// uso: npx -y tsx tools/vista.ts x,z[,raioMin,raioMax[,rumo[,folga]]] ...  → at=…&yaw=… (cole na URL com ?go&new)
// rumo (graus, atan2(z,x), ≠ 0) prende o ponto à direção em que ele fica em relação ao alvo, com `folga` (25° se omitida): serve pra ver
// uma peça de perfil (forca: o braço corre em ±x local) ou de frente (trave do totem).
import { world } from "../src/lib/world/world";
import { heightAt, waterAt } from "../src/lib/world/terrain";
const w = world();
const R: Record<string, number> = { pine: 2.6, pineTall: 1.7, birch: 2.0, deadTree: 1.2, boulder: 1.6 };
const trees = w.props.filter((p) => p.kind in R);
for (const arg of process.argv.slice(2)) {
  const [tx, tz, rmin = 9, rmax = 20, ang = 0, tol = 25] = arg.split(",").map(Number);
  let best = { score: Infinity, x: 0, z: 0 };
  for (let r = rmin; r <= rmax; r += 1.5) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      if (ang !== 0 && Math.abs(((((a * 180) / Math.PI - ang) % 360) + 540) % 360 - 180) > tol) continue;
      const x = tx + Math.cos(a) * r, z = tz + Math.sin(a) * r;
      if (waterAt(x, z) !== null || w.colliders.blocked(x, z, 0.6)) continue;
      let score = Math.abs(heightAt(x, z) - heightAt(tx, tz)) * 0.6 + r * 0.05;
      const dx = tx - x, dz = tz - z, len = Math.hypot(dx, dz);
      for (const p of trees) {
        const px = p.x - x, pz = p.z - z;
        const d = Math.hypot(px, pz);
        const rad = R[p.kind] * p.s;
        if (d < rad + 2.5) score += 50; // copa em cima da câmera
        const t = (px * dx + pz * dz) / (len * len);
        if (t > 0 && t < 0.92) {
          const off = Math.abs(px * dz - pz * dx) / len;
          if (off < rad) score += 6; // no caminho da vista
          else if (off < rad + t * len * 0.45) score += 0.4; // dentro do quadro: moldura, pesa pouco
        }
      }
      if (score < best.score) best = { score, x, z };
    }
  }
  const yaw = Math.atan2(-(tx - best.x), -(tz - best.z));
  console.log(`${arg} → at=${best.x.toFixed(1)},${best.z.toFixed(1)}&yaw=${yaw.toFixed(2)}  (nota ${best.score.toFixed(1)}, chão ${heightAt(best.x, best.z).toFixed(1)} alvo ${heightAt(tx, tz).toFixed(1)})`);
}
