/**
 * Os textos dos miúdos: um por miúdo, nenhum repetido (`minorRewards.test.ts` confere os 77). Bilhetes de aljava,
 * histórias de alforje e papéis de esconderijo viram notas do diário; as pedras estão em `lore.ts`; o resto
 * (tocas, ervas) é aviso curto na tela. Cada pool é indexado pela ORDEM do miúdo entre os do mesmo tipo
 * (tocas: entre as do mesmo desfecho, ver `tocaOutcome`).
 */
import type { Note } from "./lore";

/** 21 bilhetes de quem perdeu a aljava. */
export const ALJAVA_NOTES: readonly Note[] = [
  { title: "Bilhete do lenhador", text: "“Larguei a aljava pra correr mais leve. O lobo correu mais leve ainda.”" },
  { title: "Bilhete do aprendiz de Bram", text: "“Dois virotes são meus, o resto o ferreiro me emprestou. Devolva o resto a ele, e não conte que perdi.”" },
  { title: "Bilhete do caçador de peles", text: "“Mirei no veado e acertei a minha própria bota. Deixei tudo aqui e fui mancando.”" },
  { title: "Bilhete da viúva", text: "“Era do meu marido. Guardei por três invernos e hoje não aguentei mais o peso.”" },
  { title: "Bilhete do vigia", text: "“Quem pegar: não atire na torre. A luz de lá é de amigo, mesmo quando pisca estranho.”" },
  { title: "Bilhete do pastor", text: "“Gastei os virotes nas ovelhas erradas. Foi um dia comprido.”" },
  { title: "Bilhete da mensageira", text: "“Corro melhor sem peso. Corro porque a carta é urgente e o caminho não é.”" },
  { title: "Bilhete do peregrino", text: "“Subi com fé e desci sem aljava. Troca justa, acho.”" },
  { title: "Bilhete do mineiro", text: "“A Mina Velha me ensinou a deixar peso pra trás. A aljava foi só a primeira coisa.”" },
  { title: "Bilhete da caçadora", text: "“Escondi aqui pra voltar na lua cheia. A lua cheia veio e eu não pude vir.”" },
  { title: "Bilhete do menino", text: "“Peguei escondido do meu pai. Se ele achar, diga que caí de uma pedra.”" },
  { title: "Bilhete do desertor", text: "“Larguei a farda no riacho e a aljava aqui. Fiquei com a dignidade, que pesa menos.”" },
  { title: "Bilhete do pescador", text: "“Peixe não precisa de virote. Lobo precisa, mas ninguém foi avisar os lobos.”" },
  { title: "Bilhete do barqueiro", text: "“Esta é a de palha, que serviu enquanto durou. A de couro o rio ficou.”" },
  { title: "Bilhete do guarda do vau", text: "“Hoje o turno acabou mais cedo que eu. Larguei o ofício junto da aljava.”" },
  { title: "Bilhete do caçador cego", text: "“Não preciso ver pra saber que alguém vai achar. Boa sorte, quem quer que seja.”" },
  { title: "Bilhete do velho", text: "“Meus braços não puxam mais a corda. Que puxem os seus.”" },
  { title: "Bilhete da irmã", text: "“É a aljava do meu irmão. Ele disse que voltava antes do jantar. Ainda guardo o prato.”" },
  { title: "Bilhete do contrabandista", text: "“Isto nunca esteve aqui. Nem eu.”" },
  { title: "Bilhete da arqueira", text: "“Cinco acertos em cinco, e o sexto virote partiu a corda da minha besta. Orgulho caro.”" },
  { title: "Bilhete do eremita", text: "“Falo pouco, escrevo menos ainda: é de quem achar.”" },
];

/** 7 histórias de viajante, cada uma o fim de um caminho e com um couro riscado no fundo do alforje. */
export const ALFORJE_NOTES: readonly Note[] = [
  { title: "Alforje do tropeiro", text: "Um tropeiro levava sal pra além do forte e nunca chegou. No alforje, um couro riscado com o caminho que ele ia tomar e uma cruz onde ele não quis passar." },
  { title: "Alforje da pescadora", text: "Ela saiu do lago com a rede cheia e o rio a levou pelas costas. O alforje ficou preso na raiz, com um mapa de onde os peixes grandes se escondem." },
  { title: "Alforje do coletor de ervas", text: "Colhia pro Vau e achava tudo bonito demais pra deixar. Guardou no alforje um rabisco de onde a mata é mais fechada e não voltou pra buscá-lo." },
  { title: "Alforje do soldado", text: "Um soldado do Forte foi ver a fumaça e achou o que não devia. O alforje guarda a última ordem, um pedaço de mapa e um nó que ele não desatou." },
  { title: "Alforje do aprendiz de mapas", text: "Ele desenhava o vale sem sair do vale, e um dia saiu. Entre as tiras do alforje, a margem de um mapa com um ponto circulado três vezes." },
  { title: "Alforje da viajante", text: "Ela veio de longe atrás de um irmão e parou aqui pra amarrar a bota. No alforje, uma seta de carvão aponta pro lugar onde o irmão sumiu." },
  { title: "Alforje do vendedor de agulhas", text: "Vendeu tudo, menos a história. Está no alforje, em duas linhas e num desenho torto do que ele jurou que existia." },
];

/** 7 papéis de esconderijo (desfecho da toca): pagam um troco e apontam. */
export const ESCONDERIJO_NOTES: readonly Note[] = [
  { title: "Esconderijo do ladrão de galinhas", text: "“Aqui ficam três moedas e uma confissão. As moedas são suas. A confissão também, se tiver estômago.”" },
  { title: "Esconderijo da noiva", text: "“Guardei o dote aqui pra ninguém levar. Ninguém levou: o noivo também não veio.”" },
  { title: "Esconderijo do batedor", text: "“Marquei no verso o que vi da crista. Quem ler primeiro vence a corrida.”" },
  { title: "Esconderijo dos meninos", text: "“Aqui moram o segredo de Joni e o de Maia. Os dois são o mesmo, só que escrito diferente.”" },
  { title: "Esconderijo do ferreiro cansado", text: "“Escondi o troco do mês aqui pra Bram não achar. Se achou, finge que não.”" },
  { title: "Esconderijo do guarda", text: "“O que o capitão não sabe: aqui tem um mapa do que ele esconde.”" },
  { title: "Esconderijo do coveiro", text: "“Guardo um troco pro café dos mortos. Eles recusam, mas a gente insiste.”" },
];

/** Desfechos de uma toca (sorteados por id, ver `tocaOutcome`). */
export type TocaOutcome = "fuga" | "lobos" | "esconderijo" | "ninho";

/**
 * Avisos das tocas por desfecho, por ordem entre as do mesmo desfecho. Fuga: ordem par é pele (ouro),
 * ímpar é carne (cura). O esconderijo usa `ESCONDERIJO_NOTES`.
 */
export const TOCA_TEXTS: Readonly<Record<Exclude<TocaOutcome, "esconderijo">, readonly string[]>> = {
  fuga: [
    "Uma lebre estoura da toca e deixa a pele velha que trocava. Dá uns trocados.",
    "Uma raposa sai correndo e solta um coelho meio comido. Você aproveita o que presta e se sente melhor.",
    "Uma raposa salta a toca e esquece a pele que o vento já tinha soltado. Dá pra vender.",
    "Dois coelhos fogem; o terceiro, lento, vira a sua merenda. Você se recompõe.",
    "Uma lebre cruza as suas pernas e deixa um tufo de pelo bom de curtir. Vale uns trocados.",
    "Era uma toca de lebres, com a refeição de ontem ainda morna. Você come em pé e se levanta mais forte.",
    "Uma raposa velha foge da toca; na entrada, a pele da que não fugiu a tempo. Dá algum dinheiro.",
  ],
  lobos: [
    "Rosnado no escuro: a toca era de lobo, e a ninhada tem pai.",
    "O cheiro devia ter avisado. Dois olhos amarelos acendem no fundo.",
    "Pelos cinza no chão e um osso roído: lobo, e ele não gostou da visita.",
    "A terra ainda está quente do corpo que dormia ali. Ele acorda.",
    "Você enfia a cabeça e ouve uma respiração que não é a sua. Hora da besta.",
    "Um uivo curto do fundo e passos no chão atrás de você.",
    "A toca era um aviso pra quem sabe ler pegadas. Agora é tarde.",
  ],
  ninho: [
    "Filhotes de raposa dormem enrolados. Você sai sem acordar ninguém e se sente um bom vizinho.",
    "Um ninho de coruja no oco, três bolinhas de penugem. Elas nem piscam.",
    "Uma ninhada de lebres que ainda não tem medo de você. Você conta cinco e deixa em paz.",
    "Ovos na palha, ainda mornos. A mãe está por perto e você tem juízo.",
    "Filhotes de lobo dormindo e a mãe longe. Você anota o lugar e vai embora na ponta dos pés.",
    "Um casal de martas guarda o ninho. Elas te olham como quem diz: siga.",
    "Penugem no chão e um pio fraco lá no fundo. Valeu a visita, mesmo de longe.",
  ],
};

/** 7 avisos de erva de frasco, um por erva (a contagem das três vem à parte). */
export const ERVA_TEXTS: readonly string[] = [
  "Erva de frasco, de folha larga e cheiro de cobre. O sumo fecha cortes.",
  "Um tufo de erva de frasco ao pé de um tronco podre, que é onde ela gosta.",
  "Erva de frasco perto d'água: a mais verde que você já viu na mata.",
  "Você reconhece a erva pela folha em forma de gota e colhe sem arrancar a raiz.",
  "Erva de frasco numa fresta de pedra, teimosa como todo remédio bom.",
  "Uma erva de frasco com orvalho nas pontas. Você a guarda sem amassar.",
  "A última erva da trilha, mais amarga que as outras e a mais forte.",
];
