import * as THREE from "three";

/** Textura procedural num canvas quadrado, com sorteio determinístico. */
export function canvasTexture(
  n: number,
  draw: (g: CanvasRenderingContext2D, n: number, rnd: () => number) => void,
  repeat = 1,
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  if (!g) throw new Error("sem canvas 2d pra textura");
  let seed = 12345;
  draw(g, n, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/** Escamas: fileiras de arcos desencontrados, com brilho variando de escama pra escama. */
export const scaleTexture = (): THREE.CanvasTexture =>
  canvasTexture(
    256,
    (g, n, rnd) => {
      g.fillStyle = "#777";
      g.fillRect(0, 0, n, n);
      const r = n / 8;
      for (let row = -1; row < 11; row++) {
        for (let col = -1; col < 9; col++) {
          const x = col * r + (row % 2 ? r / 2 : 0);
          const y = row * r * 0.8;
          const v = 150 + Math.floor(rnd() * 105);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.strokeStyle = "#1a1a1a";
          g.lineWidth = 5;
          g.beginPath();
          g.arc(x + r / 2, y, r * 0.62, 0, Math.PI);
          g.fill();
          g.stroke();
        }
      }
    },
    3,
  );
