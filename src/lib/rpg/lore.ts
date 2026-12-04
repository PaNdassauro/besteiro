/**
 * Notas do diário: páginas de diário, lápides, inscrições e a carta de Ilse. Só dados; `story.ts`
 * guarda quais o besteiro já leu (`Story.notes`) e `journalNotes` as devolve na ordem em que foram lidas.
 * O id das notas de achado é `<tipo>.<id do achado>`.
 */
export type Note = { title: string; text: string };

export const NOTES: Readonly<Record<string, Note>> = {
  "diario.7": {
    title: "Página do mascate",
    text: "“Vendi sal, agulha e cera no Forte até o ano em que a guarnição sumiu. Os soldados não foram embora: foram trocados. Guarde isso, quem ler.”",
  },
  "diario.13": {
    title: "Página do tropeiro",
    text: "“Passei pelo túmulo de Ossofundo ao anoitecer e os mortos estavam de pé, todos virados pro pico. Esperando. Não quis saber o quê.”",
  },
  "diario.19": {
    title: "Página do carroceiro do sal",
    text: "“O vale tinha sete ninhos de dragão antes do inverno longo. Anotei porque o sal derrete e o papel fica.”",
  },
  "cova.2": { title: "Lápide do pastor", text: "Na pedra torta: “Aqui jaz um pastor que contou ovelha até o fim. Faltou uma.”" },
  "cova.8": { title: "Lápide do peregrino", text: "Na pedra: “Peregrino sem nome. Veio rezar no pico e voltou só até aqui.”" },
  "cova.20": { title: "Pedra do náufrago", text: "Riscado na pedra: “O lago não devolve. Eu também não devolvi o que levei.”" },
  "ruina.9": {
    title: "Inscrição da sentinela",
    text: "No muro caído: “Aqui a guarnição jurou guardar a estrada.” A estátua não tem rosto: o escultor nunca viu o capitão.",
  },
  "ruina.21": { title: "Inscrição da atalaia", text: "Na pedra gasta: “Atalaia da Cinza. Quem acende a luz avisa o vale. Quem apaga também.”" },
  "carta.ilse": {
    title: "A carta de Ilse",
    text: "“Hakon, desça pro jantar. Se não descer, procure a cabana do Ermitão da Serra, a oeste da vila: lá ficou o mapa velho do nosso pai. Peixe e saudade, Ilse.”",
  },
};

export const noteIds = (): string[] => Object.keys(NOTES);
