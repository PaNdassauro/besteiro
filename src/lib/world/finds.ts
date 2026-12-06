/**
 * Achados fora da estrada: pequenos lugares escondidos pelo vale, cada um com um baú.
 * Coordenadas escolhidas à mão (e conferidas com o relevo em `finds.test.ts`): a mais de 45 m de
 * qualquer estrada, a mais de 60 m de qualquer lugar de `PLACES`, em chão seco e quase plano.
 * `allSites()` monta as construções de cada um a partir de `kind`, em volta de (x, z), com o baú em `loot`.
 */

export type FindKind = "cova" | "eremita" | "carroca" | "mirante" | "ruina" | "bote" | "esconderijo" | "altar";

export type Find = {
  id: number;
  kind: FindKind;
  name: string;
  x: number;
  z: number;
  /** onde fica o que se pega (baú, sacola) */
  loot: { x: number; z: number };
  /** pista curta, em português, que um NPC ou placa poderia dar */
  hint: string;
};

/** Raio (m) em volta do achado onde não nasce mato. */
export const FIND_CLEAR = 7;

const f = (id: number, kind: FindKind, name: string, x: number, z: number, lx: number, lz: number, hint: string): Find => ({
  id,
  kind,
  name,
  x,
  z,
  loot: { x: lx, z: lz },
  hint,
});

const DATA: readonly Find[] = [
  // noroeste
  f(1, "mirante", "Mirante da Gralha", -150, -50, -147.2, -51.6, "Na crista a noroeste, entre o rio e o pico: um marco de pedras com um pano rasgado, e um baú ao pé."),
  f(2, "cova", "Cova do Pastor", -250, -35, -250.9, -31.7, "Perto da nascente do rio, a oeste: um pastor foi enterrado ali com a bolsa, sob uma lápide torta."),
  f(3, "bote", "Bote do Barqueiro", -185, -10, -186.2, -5.6, "Rio acima, na margem norte: um bote velho encalhado, e o barqueiro deixou um baú em terra."),
  f(4, "altar", "Pedra da Última Palavra", -45, -255, -47.7, -257.7, "A oeste da Mina Velha, no fundo da mata: uma pedra com sulcos que brilham de noite."),
  f(5, "eremita", "Cabana do Ermitão Mudo", -10, -175, -14.4, -173.8, "Entre a estrada da mina e a do pico, no meio da mata, sai fumaça de uma chaminé torta."),
  // nordeste
  f(6, "mirante", "Mirante do Falcão", 170, -190, 169.2, -193.1, "Acima do Forte Quebrado, no alto: um marco de pedras com um estandarte rasgado."),
  f(7, "carroca", "Carroça do Mascate", 250, -25, 253, -22, "Entre a Torre do Vigia e o Forte, longe da estrada, jaz uma carroça tombada. O mascate nunca chegou."),
  f(8, "cova", "Cova do Peregrino", 105, -130, 107.4, -132.4, "Na campina entre a mina e o forte, uma cova tem um montinho de pedras na cabeceira."),
  f(9, "ruina", "Ruína da Sentinela", 250, -155, 248.9, -159.1, "A leste do forte, um muro caído e uma estátua sem rosto guardam o que sobrou."),
  f(10, "esconderijo", "Toca do Contrabandista", 15, -255, 11.4, -257.1, "A oeste da Mina Velha, escondida do caminho: uma barraca e caixotes de contrabando."),
  // sudoeste
  f(11, "mirante", "Mirante da Nuvem Baixa", -205, 180, -205.8, 176.9, "Na colina a sudoeste, entre o túmulo e o acampamento: dali se vê o vale inteiro."),
  f(12, "eremita", "Cabana do Ermitão da Serra", -240, 130, -244, 127.7, "Sob a serra, a oeste da vila: uma cabana torta, de porta aberta e fogueira fria. Quem morava ali partiu."),
  f(13, "carroca", "Carroça do Tropeiro", -40, 235, -36.4, 232.9, "Ao sul da vila, longe da estrada, uma carroça tombada com um esqueleto ao lado."),
  f(14, "altar", "Pedra Rúnica do Vau", -105, 65, -101.2, 65, "Na campina a oeste do rio, entre a vila e a encruzilhada: uma pedra alta com sulcos."),
  f(15, "bote", "Bote do Pescador Afogado", -135, 5, -136.2, 9.4, "Rio acima, na margem sul: um bote emborcado e o baú de um pescador que não voltou."),
  f(16, "esconderijo", "Esconderijo dos Falsos Caçadores", -145, 165, -148.6, 162.9, "Entre a vila e o Acampamento dos Caçadores, fora da trilha: uma barraca e caixotes."),
  // sudeste
  f(17, "mirante", "Mirante da Garça", 200, 120, 196.9, 119.2, "Na colina ao sul da estrada da torre, perto do lago: um marco e um estandarte rasgado."),
  f(18, "eremita", "Cabana do Ermitão do Leste", 205, 5, 206.2, 0.6, "A leste das Pedras de Pé, no meio da mata: uma cabana pequena de chaminé torta."),
  f(19, "carroca", "Carroça do Sal", 140, 15, 140, 19.2, "Ao sul das Pedras de Pé, perdida da estrada: uma carroça tombada de sacas de sal."),
  f(20, "cova", "Cova do Náufrago", 240, 160, 238.3, 162.9, "A sudeste do lago, longe de tudo: uma cova e um montinho de pedras."),
  f(21, "ruina", "Ruína da Atalaia Velha", 40, 145, 44.1, 146.1, "Ao sul da encruzilhada, perto do rio: um muro caído e uma estátua gasta."),
];

let cache: Find[] | null = null;

/** Os achados do vale, sempre os mesmos e na mesma ordem (por `id`). */
export function finds(): Find[] {
  if (cache) return cache;
  cache = DATA.map((a) => ({ ...a, loot: { ...a.loot } }));
  return cache;
}
