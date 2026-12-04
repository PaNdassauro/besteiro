/**
 * Entrada. `?arena`: a luta de chefe antiga, sozinha (o duelo com o dragão). Sem nada: Brumafria.
 */
if (new URLSearchParams(location.search).has("arena")) void import("./arenaMain");
else void import("./worldMain");
