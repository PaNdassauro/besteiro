/**
 * Os textos dos miúdos: um por miúdo, nenhum repetido (`minorRewards.test.ts` confere todos). Bilhetes de aljava,
 * histórias de alforje e papéis de esconderijo viram notas do diário; as pedras estão em `lore.ts`; o resto
 * (tocas, ervas) é aviso curto na tela. Cada pool é indexado pela ORDEM do miúdo entre os do mesmo tipo
 * (tocas: entre as do mesmo desfecho, ver `tocaOutcome`).
 */
import type { Note } from "./lore";

/**
 * Pra onde um bilhete, alforje ou esconderijo aponta, escolhido à mão pra bater com o texto: um achado
 * (`finds()`), um marco (índice de `WAYMARKS`) ou outro miúdo (`minors()`, o elo seguinte de uma cadeia).
 */
export type MinorTarget = { type: "achado"; id: number } | { type: "marco"; index: number } | { type: "miudo"; id: number };

/** Uma nota de miúdo que aponta. */
export type PointNote = Note & { target: MinorTarget };

const achado = (id: number): MinorTarget => ({ type: "achado", id });
const marco = (index: number): MinorTarget => ({ type: "marco", index });
const miudo = (id: number): MinorTarget => ({ type: "miudo", id });

/**
 * 21 bilhetes de quem perdeu a aljava, na ordem das aljavas de `minors()`. Três são o começo de uma cadeia (irmã,
 * pescador, desertor) e apontam pro alforje seguinte; os outros apontam pro achado ou marco do texto.
 */
export const ALJAVA_NOTES: readonly PointNote[] = [
  { title: "Bilhete do pescador", text: "“Minha mulher foi atrás do que a rede não pegou e levou o alforje. Se o achar, siga o rabisco: ela marcou o caminho de volta, e eu não soube andá-lo.”", target: miudo(25) },
  { title: "Bilhete do caçador de corvos", text: "“Mirei numa gralha e errei de novo. Ela pousa no marco de pedras da crista, rindo; o baú ao pé é de quem subir.”", target: achado(1) },
  { title: "Bilhete do mensageiro", text: "“Corro melhor sem peso. Meu recado era pro moledro do canto sul do vale; entregue por mim, se passar por lá.”", target: marco(4) },
  { title: "Bilhete do viajante da serra", text: "“Deixei a aljava aqui e fui trocar sal no varal da serra. O vigia não gosta de visita: leve alguma coisa.”", target: marco(1) },
  { title: "Bilhete do pastor", text: "“Fui pedir conselho ao ermitão da serra e deixei a aljava no caminho. A cabana já estava vazia; só a fogueira fria sabe pra onde ele foi.”", target: achado(12) },
  { title: "Bilhete do menino", text: "“Falei meia hora com o ermitão que não fala. Voltei sem a aljava e com a sensação de ter sido ouvido.”", target: achado(5) },
  { title: "Bilhete do vigia da estrada", text: "“Jurei guardar a estrada como a guarnição jurou, e larguei a aljava junto da ruína da sentinela, que não tem mais quem guarde.”", target: achado(9) },
  { title: "Bilhete do pedreiro", text: "“Quem contou as pedras do muro sem teto sabe quanto custou. Eu contei, desisti e larguei a aljava.”", target: marco(2) },
  { title: "Bilhete da pastora", text: "“Larguei a aljava e fui rezar na lápide da que foi atrás da ovelha. A pedra é fria, mas o chão em volta é mais.”", target: marco(10) },
  { title: "Bilhete do carroceiro", text: "“Perdi a aljava no mesmo dia em que a carroça do tropeiro tombou. Passei por lá e não tive coragem de olhar dentro.”", target: achado(13) },
  { title: "Bilhete da irmã", text: "“É a aljava do meu irmão. Ele disse que voltava antes do jantar. Uma viajante passou perguntando por ele, e marquei no verso onde ela deixou o alforje.”", target: miudo(47) },
  { title: "Bilhete do desertor", text: "“Larguei a farda no riacho e a aljava aqui. Se quiser saber por quê, ache o alforje do soldado que foi ver a fumaça: marquei o lugar no verso.”", target: miudo(36) },
  { title: "Bilhete do vaqueiro", text: "“Toquei a pedra rúnica do vau de dia e nada. Larguei a aljava de raiva. Dizem que ela só responde de noite.”", target: achado(14) },
  { title: "Bilhete do barqueiro", text: "“Troquei minha aljava pelo frete do barqueiro. Ele deixou o bote encalhado rio acima, e o baú dele junto.”", target: achado(3) },
  { title: "Bilhete do carregador de sal", text: "“Larguei a aljava pra carregar sal. A carroça do sal tombou ao sul das pedras de pé, e o sal é de quem puder levar.”", target: achado(19) },
  { title: "Bilhete do romeiro", text: "“Prometi deixar a aljava na cova do peregrino, mas o fôlego acabou aqui. Cumpra por mim, se puder.”", target: achado(8) },
  { title: "Bilhete do contador de ovelhas", text: "“Contei ovelhas até dormir e acordei sem a aljava. A cova do pastor, lá na nascente, tem uma a menos pra contar.”", target: achado(2) },
  { title: "Bilhete do vigia do lago", text: "“Perdi a aljava subindo a colina da garça, perto do lago. De lá se vê quem vem; ninguém vinha, então relaxei.”", target: achado(17) },
  { title: "Bilhete do credor", text: "“O mascate me devia dois virotes e nunca chegou. A carroça dele tombou entre a torre e o forte; fique com o que achar.”", target: achado(7) },
  { title: "Bilhete do primo", text: "“Meu primo pescador não voltou do rio. O bote dele emborcou rio acima e eu fiquei com a aljava.”", target: achado(15) },
  { title: "Bilhete da arqueira", text: "“Do mirante do falcão se vê o forte inteiro. Subi pra espiar e voltei sem aljava; o falcão levou, juro.”", target: achado(6) },
];

/**
 * As histórias de viajante, na ordem dos alforjes (34; cada uma aponta um alvo que nenhum outro alforje tem: `minorRewards.test.ts`). Os alforjes da viajante, da pescadora e do soldado são o elo do
 * meio de uma cadeia e apontam pro esconderijo seguinte.
 */
export const ALFORJE_NOTES: readonly PointNote[] = [
  { title: "Alforje do aprendiz de mapas", text: "Ele desenhava o vale sem sair do vale, e um dia saiu até o moledro do fim do mapa. No alforje, a margem de um mapa com um ponto circulado três vezes: o moledro.", target: marco(6) },
  { title: "Alforje do coletor de ervas", text: "Colhia ervas pro Vau e achava tudo bonito demais pra deixar. Guardou no alforje um rabisco da cabana pequena do leste, no meio da mata, e não voltou pra buscá-lo.", target: achado(18) },
  { title: "Alforje da pescadora", text: "Ela saiu do lago com a rede cheia e o rio a levou pelas costas. O alforje ficou preso na raiz, com um rabisco do esconderijo onde ela guardava o que não vendia.", target: miudo(34) },
  { title: "Alforje do soldado", text: "Um soldado do Forte foi ver a fumaça e achou o que não devia. O alforje guarda a última ordem e um rabisco do esconderijo do guarda, onde ele tentou se proteger.", target: miudo(70) },
  { title: "Alforje da viajante", text: "Ela veio de longe atrás de um irmão e parou aqui pra amarrar a bota. No alforje, uma seta de carvão leva ao esconderijo onde o irmão guardava o que não contava a ninguém.", target: miudo(67) },
  { title: "Alforje do tropeiro", text: "Um tropeiro subiu a crista pra ver se o vale tinha fim. O alforje ficou na trilha, com um rabisco do mirante da gralha e uma cruz onde ele não quis passar.", target: achado(1) },
  { title: "Alforje do vendedor de agulhas", text: "Vendia agulhas e jurou ter visto uma estátua se mexer. Está no alforje, em duas linhas e num desenho torto: a estátua sem nome, ao pé da serra.", target: marco(5) },
  { title: "Alforje do atravessador", text: "Atravessava mercadoria sem pagar a estrada e parou aqui pra contar o lucro. No alforje, a conta e um rabisco da barraca escondida a oeste da Mina Velha, onde o contrabandista guarda os caixotes.", target: achado(10) },
  { title: "Alforje do contador de ninhos", text: "Contava ninhos de dragão pra dar a conta ao vale e achou o número grande demais. No alforje, só a conta riscada e um desenho do varal de peles onde os outros contadores penduram os couros.", target: marco(7) },
  { title: "Alforje do guia de serra", text: "Levava viajantes pelo atalho da serra e cobrava em histórias. No alforje, um nó de corda e o desenho do varal onde ele deixava o recibo, pendurado num couro.", target: marco(17) },
  { title: "Alforje da cozinheira de acampamento", text: "Cozinhava pros falsos caçadores até descobrir que o cervo era do vizinho. No alforje, uma colher de pau e o mapa da barraca onde largou o panelão.", target: achado(16) },
  { title: "Alforje da lavadeira", text: "Lavava roupa no rio e jurou ter visto um bote passar sozinho, devagar. No alforje, o sabão e um rabisco do bote do pescador afogado, riscado três vezes pra não esquecer.", target: achado(15) },
  { title: "Alforje do carvoeiro", text: "Queimava lenha pro forte e dizia que a atalaia velha ainda acendia à noite. Guardou no alforje um pedaço de carvão e o desenho da ruína, com uma janela circulada.", target: achado(21) },
  { title: "Alforje do guarda-livros", text: "Conferia as contas do forte e achou uma que não fechava. No alforje, o livro-caixa aberto num número riscado e o desenho da estátua da balança, com uma seta sob o prato.", target: marco(15) },
  { title: "Alforje do cego de feira", text: "Vendia palpite de clima e dizia que a garça via o tempo antes de todos. No alforje, um cajado dobrado e o desenho do mirante da garça, com um círculo onde ele se apoiava.", target: achado(17) },
  { title: "Alforje da parteira", text: "Atravessou o vale de noite pra um parto e o alforje ficou no caminho. Dentro, panos limpos e o desenho da carroça do tropeiro, onde ela pedia carona e ouvia mais do que devia.", target: achado(13) },
  { title: "Alforje do tosquiador", text: "Tosquiava ovelha de pastor em pastor e esqueceu o alforje no caminho de uma cova de pedras. No fundo, a tesoura enferrujada e o mapa da cova do pastor, com um X que ele mesmo riscou e depois cobriu.", target: achado(2) },
  { title: "Alforje do sineiro", text: "Tocava o sino do Vau e deixou de tocar no dia em que não soube pra quem. No alforje, uma corda gasta e o desenho da lápide do tropeiro sem carga, com um sino no lugar do nome.", target: marco(14) },
  { title: "Alforje do afiador", text: "Afiava faca de feira em feira e largou o alforje numa carroça que não era a dele. Dentro, a pedra de amolar e o desenho da carroça do mascate, com uma seta e a palavra “devolva”.", target: achado(7) },
  { title: "Alforje do cantador de feira", text: "Cantava a história dos ninhos de dragão por uma moeda e nunca terminou a última estrofe. O alforje guarda a letra e um rabisco do totem de caveiras, onde ele a esquecia de propósito.", target: marco(20) },
  { title: "Alforje do remador", text: "Remava gente pra lá e pra cá até o dia em que o lago quis ficar com o barco. O alforje boiou até aqui, com um pedaço de mapa: a cova do náufrago, na beira.", target: achado(20) },
  { title: "Alforje do pastor de cabras", text: "Levava as cabras pela mata pra fugir do imposto. No alforje, um queijo duro como pedra e o desenho da fumaça do caçador de mata fechada, o único fogo onde ninguém cobrava passagem, com uma cabra no lugar da cruz.", target: marco(18) },
  { title: "Alforje do mensageiro da serra", text: "Subia a serra com cartas que ninguém queria receber. No alforje, uma carta sem selo e o desenho de uma cabana torta, com a chaminé riscada de fumaça e a ordem “entregar em mãos”.", target: achado(12) },
  // rodada 15: sete alforjes em chão aberto ou de mata rala, nos buracos da medida "só o que paga ou tem nome"
  { title: "Alforje do medidor de passos", text: "Contava os passos entre os marcos do vale e perdeu a conta aqui, a meio caminho do fim do mapa. No alforje, uma corda com nós e o desenho da cabana do ermitão mudo, com a contagem de um marco até a porta dele riscada e refeita três vezes.", target: achado(5) },
  { title: "Alforje do pedreiro de volta", text: "Voltava de um serviço no muro sem teto e largou o alforje na subida. Dentro, uma colher de pedreiro lascada e um croqui do muro, com a porta riscada no lugar errado, de propósito, pra enganar ladrão.", target: marco(2) },
  { title: "Alforje do apanhador de seixos", text: "Colhia seixos redondos pro moinho e tropeçou no próprio saco. Dentro, três pedras de rio e um mapa do menir do desfiladeiro, com um sulco desenhado no lugar onde ele apoiava a mão pra subir.", target: marco(13) },
  { title: "Alforje do contador de aves", text: "Subia a colina todo fim de tarde pra contar garças e parou aqui pra tirar uma pedra da bota. No alforje, um caderno de riscos, um por ave, e o desenho da carroça do sal tombada, onde os corvos pousavam, com a hora marcada ao lado.", target: achado(19) },
  { title: "Alforje do falcoeiro sem falcão", text: "Perdeu o falcão numa tempestade e saiu atrás dele com a luva ainda no braço. No alforje, a luva velha, um capuz de couro e o desenho do mirante do falcão, com um X onde a ave costumava pousar.", target: achado(6) },
  { title: "Alforje do lenhador de mortas", text: "Procurava a árvore descascada mais alta do vale pra fazer dela um mastro e achou o caminho torto. No alforje, um serrote sem dentes e um rabisco da árvore do desertor, com a copa seca e um nome riscado no pé.", target: marco(22) },
  { title: "Alforje da bordadeira de bandeiras", text: "Bordava estandartes pro Forte e andou por aqui atrás de linha vermelha. No alforje, carretéis, uma agulha torta e o desenho da pedra que brilha de noite, com um fio vermelho bordado em volta de cada sulco.", target: achado(4) },
  // rodada 16: quatro alforjes nos buracos da régua sem o cume, cada um com um alvo que nenhum outro alforje tem (`minorRewards.test.ts` confere)
  { title: "Alforje do salgador de peles", text: "Salgava couro pra vender no varal da serra e largou o alforje sob uma raiz, com o sal ainda úmido. Dentro, um pedaço de couro com o desenho do varal onde ele trocava pele por sal, e uma conta de dois por um.", target: marco(1) },
  { title: "Alforje do escrivão de epitáfios", text: "Passava de menir em menir copiando o que os mortos riscavam e perdeu o alforje no caminho. Dentro, um caderno com o menir da beira oeste, as três mãos copiadas uma abaixo da outra e a quarta linha em branco.", target: marco(0) },
  { title: "Alforje do calafate", text: "Calafetava bote de pescador e parou aqui pra comer. No alforje, estopa, piche seco e o desenho do bote encalhado rio acima, com o baú do barqueiro marcado por um prego torto.", target: achado(3) },
  { title: "Alforje do entalhador de runas", text: "Entalhava sulcos de pedra em pedra e jurava que um deles falava. No alforje, o cinzel gasto e o desenho da pedra rúnica do vau, com um dedo traçado sobre o sulco que respondia de noite.", target: achado(14) },
];

/**
 * 10 papéis de esconderijo (desfecho da toca), na ordem das tocas desse desfecho: pagam um troco e apontam. Os da
 * pescadora, do irmão e do guarda fecham as três cadeias e apontam cada um pro achado que a cadeia contava.
 */
export const ESCONDERIJO_NOTES: readonly PointNote[] = [
  { title: "Esconderijo do ladrão de galinhas", text: "“Aqui ficam três moedas e uma confissão. As moedas são suas. A confissão está nas sacas da carroça do sal, que ninguém abre.”", target: achado(19) },
  { title: "Esconderijo do batedor", text: "“Marquei no verso o que vi da crista: um varal de peles no fim do vale e o rastro de quem o pendurou. Quem ler primeiro vence a corrida.”", target: marco(7) },
  { title: "Esconderijo do coveiro", text: "“Guardo um troco pro café dos mortos. Eles recusam, mas a gente insiste. A lápide do coveiro, lá no canto do vale, conhece o resto da conversa.”", target: marco(3) },
  { title: "Esconderijo da noiva", text: "“Guardei o dote aqui pra ninguém levar. Ninguém levou: o noivo também não veio. Foi pedir ajuda ao contrabandista e não voltou.”", target: achado(10) },
  { title: "Esconderijo da pescadora", text: "“Guardei aqui o que o rio devolveu e a última coisa que quis dizer. Está riscada na pedra que brilha de noite, no fundo da mata, onde ninguém lê.”", target: achado(4) },
  { title: "Esconderijo do irmão", text: "“Três moedas e o fim da história: o lago não devolveu o remo, e eu fiquei. Quem me procura, procure a cova de pedras na beira, que fiz com as próprias mãos.”", target: achado(20) },
  { title: "Esconderijo do guarda", text: "“O que o capitão não sabe: aqui tem um mapa do que ele esconde. É a estátua sem rosto, a leste do forte, e quem manda nela não é de pedra.”", target: achado(9) },
  { title: "Esconderijo do mensageiro cansado", text: "“Troco pra quem passar. Fiquei entre ir e ficar e acabei guardando o dinheiro e indo. No menir das duas estradas, o sulco de ‘ficar’ gastou-se por minha conta.”", target: marco(8) },
  { title: "Esconderijo do vigia da cinza", text: "“Aqui um troco pra quem não tem pressa. O resto do que sei está gravado no alto do muro da guarda, junto do aviso das brasas, que ninguém lê até o fogo descer.”", target: marco(9) },
  { title: "Esconderijo do vigia do desfiladeiro", text: "“Duas moedas e um aviso: o menir lá embaixo marca a última vista do vale. Quem sobe sem ler o menir sobe duas vezes.”", target: marco(13) },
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
    "Um coelho dispara da toca e esquece o resto do almoço. Você se serve sem culpa e se sente mais inteiro.",
  ],
  lobos: [
    "Rosnado no escuro: a toca era de lobo, e a ninhada tem pai.",
    "O cheiro devia ter avisado. Dois olhos amarelos acendem no fundo.",
    "Pelos cinza no chão e um osso roído: lobo, e ele não gostou da visita.",
    "A terra ainda está quente do corpo que dormia ali. Ele acorda.",
    "Você enfia a cabeça e ouve uma respiração que não é a sua. Hora da besta.",
    "Um uivo curto do fundo e passos no chão atrás de você.",
    "A toca era um aviso pra quem sabe ler pegadas. Agora é tarde.",
    "Um rosnado seco no escuro e o brilho de dentes. A toca tem dono, e o dono acaba de voltar da caça.",
    "Cheiro de bicho molhado e um osso de cervo na entrada. Do fundo vem um passo lento e pesado.",
    "A toca fede a carniça e a lã molhada. No escuro, um par de olhos baixos e um rosnado de quem já jantou e ainda quer mais.",
    "A entrada da toca está lisa de tanto passar corpo grande. Antes de você pensar em recuar, o chão treme.",
  ],
  ninho: [
    "Filhotes de raposa dormem enrolados. Você sai sem acordar ninguém e se sente um bom vizinho.",
    "Um ninho de coruja no oco, três bolinhas de penugem. Elas nem piscam.",
    "Uma ninhada de lebres que ainda não tem medo de você. Você conta cinco e deixa em paz.",
    "Ovos na palha, ainda mornos. A mãe está por perto e você tem juízo.",
    "Filhotes de lobo dormindo e a mãe longe. Você anota o lugar e vai embora na ponta dos pés.",
    "Um casal de martas guarda o ninho. Elas te olham como quem diz: siga.",
    "Penugem no chão e um pio fraco lá no fundo. Valeu a visita, mesmo de longe.",
    // rodada 15
    "Um ninho de gralha no oco do tronco, com ovos azuis manchados. Uma gralha adulta te olha da copa sem gritar.",
    "Filhotes de toupeira no escuro, cegos e rosados, amontoados uns nos outros. Você tapa a boca da toca com uma folha e sai.",
    "Uma raposa velha dorme de nariz na cauda, e um filhote brinca com a ponta dela. Você sai sem fazer barulho.",
    "Ovos de perdiz na grama, tantos que a mãe não tem asa pra todos. Você conta onze e a deixa em paz.",
    "Um ouriço enrolado no fundo do buraco, com folha seca presa nos espinhos. Quando você sai, ele ainda não desenrolou.",
    "Uma ninhada de gambás sem medo nenhum. Eles cheiram a sua bota, concluem que você é inofensivo e voltam a dormir.",
    "A toca é de uma coruja pequena, que abre um olho, avalia você e o fecha de novo. Você toma isso por licença.",
    "Pegadas de lebre em volta da toca e pelo macio no fundo, ainda morno. Você sai com a sensação de ter chegado cedo demais.",
    "Um casal de martas: a mãe de guarda, o filhote de olhos fechados. Ela encara você por muito tempo, e você faz uma reverência torta antes de ir.",
    // rodada 16
    "Um ninho de pica-pau no tronco oco de uma bétula, com um filhote que já tem a cabeça vermelha. Ele grita pedindo comida, e você sai pra não ser confundido com a mãe.",
    "Duas lebres pequenas se apertam no fundo da toca, de orelha caída. A mãe espia de longe, e você se afasta devagar, de costas.",
    "Uma ninhada de doninhas brinca na entrada, mordendo a própria cauda. Elas não têm medo de bota nenhuma.",
    "O ninho de um cuco fora de casa: um ovo grande demais no meio de ovos pequenos. Ninguém na toca percebeu, ou ninguém quis perceber.",
    "Filhotes de texugo dormem em pilha sobre um colchão de folha seca. Um deles ronca, e você ri baixo e vai embora.",
    "A toca está cheia de penas de pato, e uma cai na sua mão. Você a guarda atrás da orelha e segue.",
    "Um casal de corujas-do-mato guarda três ovos no fundo escuro da toca. Os dois olham pra você sem piscar, e você devolve o olhar com respeito.",
    "Pegadas minúsculas de raposa saem da toca em fila e somem na grama. Os filhotes estão aprendendo a andar, e você chegou na aula.",
    "Um ninho de vespa de papel pende do teto da entrada, quieto como um sino. Você passa por baixo sem respirar.",
  ],
};

/** 8 avisos de erva de frasco, um por erva (a contagem das três vem à parte). */
export const ERVA_TEXTS: readonly string[] = [
  "Erva de frasco, de folha larga e cheiro de cobre. O sumo fecha cortes.",
  "Um tufo de erva de frasco ao pé de um tronco podre, que é onde ela gosta.",
  "Erva de frasco perto d'água: a mais verde que você já viu na mata.",
  "Você reconhece a erva pela folha em forma de gota e colhe sem arrancar a raiz.",
  "Erva de frasco numa fresta de pedra, teimosa como todo remédio bom.",
  "Uma erva de frasco com orvalho nas pontas. Você a guarda sem amassar.",
  "A última erva da trilha, mais amarga que as outras e a mais forte.",
  "Erva de frasco numa clareira pequena, sozinha e viçosa. Você colhe e agradece a quem plantou, se foi alguém.",
];

/**
 * 12 jiraus de caçador (os usáveis de mata, na ordem de `minors()`; 6 da rodada 14 e 6 da 16): subir dá a vista, que marca no mapa um lugar a ~100 m, o do
 * texto. O alvo bate com o rumo e a distância do jirau (`minor.test.ts` confere que ficam entre 70 e 220 m e que o texto diz o ponto cardeal CALCULADO do vetor).
 */
export const JIRAU_NOTES: readonly PointNote[] = [
  { title: "Jirau do pastor", text: "Do alto, ao sul, um monte baixo cercado de pedras em fileira, como ovelhas contadas: a cova do pastor. Alguém riscou o rumo na tábua do piso, com a unha.", target: achado(2) },
  { title: "Jirau do lenhador", text: "Uma fumaça fraca ao sul, subindo reta de um teto de capim: a cabana do ermitão da serra. O lenhador que armou o jirau riscou na guarda: “chaminé que não apaga é casa com dono.”", target: achado(12) },
  { title: "Jirau do vigia de ninhos", text: "Daqui se vê, a nordeste, uma cabana sem vizinho e sem fala: a do ermitão mudo. Na guarda, dezessete riscos de gente que subiu só pra olhar e desceu sem dizer o que viu.", target: achado(5) },
  { title: "Jirau do contrabandista", text: "A nordeste, um tapume torto entre as árvores e, atrás dele, a sombra de caixotes: a toca do contrabandista. O piso está limpo de folha, como se alguém subisse todo dia.", target: achado(10) },
  { title: "Jirau da atalaia", text: "Ao norte, acima da copa, os dentes de uma torre sem teto: a atalaia velha. Quem armou o jirau queria o mesmo que a guarnição: ver quem vem antes de ser visto.", target: achado(21) },
  { title: "Jirau do mascate", text: "A nordeste, duas rodas de carroça viradas pro céu, brilhando no meio do mato: a carroça do mascate. A escada tem um degrau novo, de quem sobe e desce com pressa.", target: achado(7) },
  // rodada 16: seis jiraus; o texto diz o rumo (`minor.test.ts` confere contra o vetor de verdade) e o alvo fica entre 70 e 220 m
  { title: "Jirau do vigia da noite", text: "A leste, entre os troncos, uma pedra baixa cujos sulcos acendem de noite como brasa fria: a Pedra da Última Palavra. Na tábua do piso alguém riscou um tracinho por noite em que a viu brilhar, e parou no vigésimo.", target: achado(4) },
  { title: "Jirau do lavrador de caixotes", text: "A leste, fora da trilha, o telhado de lona de uma barraca e uma pilha de caixotes: o esconderijo dos falsos caçadores. Do alto se vê que a fumaça de lá só sobe à tarde, quando ninguém devia estar cozinhando.", target: achado(16) },
  { title: "Jirau do guarda de pedras", text: "A noroeste, na campina, um montinho de pedras na cabeceira de uma cova: a do peregrino. Alguém armou o jirau só pra vigiar essa pilha e anotou na guarda quantas pedras sumiram a cada lua.", target: achado(8) },
  { title: "Jirau do viúvo", text: "A sudeste, na margem do rio, um bote de barriga pra cima e um baú junto: o do pescador afogado. Na tábua do piso, a marca de uma bota molhada, de quem subiu pra ver se ele voltava.", target: achado(15) },
  { title: "Jirau do contador de gralhas", text: "A noroeste, na crista, um pano rasgado se agita num marco de pedras: o mirante da gralha. Quem armou o jirau contou a gralha pousando ali sempre na mesma hora e riscou a hora na guarda.", target: achado(1) },
  { title: "Jirau do desenhista de garças", text: "Ao sul, num morro perto do lago, um marco e um estandarte rasgado: o mirante da garça. Dá pra ver as garças pousando uma a uma, e na guarda alguém desenhou cada uma com a perna levantada.", target: achado(17) },
];

/** 29 árvores ocas com colmeia: o mel é o aviso curto na tela (as seis de palha curam; as outras enchem o fôlego e dão um pouco de XP). */
export const COLMEIA_TEXTS: readonly string[] = [
  "O mel escorre do tronco oco, escuro e grosso. As abelhas, de mau humor, deixam você tirar um favo.",
  "Um favo inteiro, ainda morno de sol, sai do oco da árvore. É doce a ponto de fechar a garganta.",
  "A colmeia pende de um galho quebrado. Você tira o mel com a faca e as abelhas fingem não ver.",
  "No oco, o mel é tão escuro que parece breu. Tem gosto de resina e de verão.",
  "Fumaça de palha seca acalma as abelhas, e o favo sai sem uma ferroada. O mel cola nos dedos por duas horas.",
  "Alguém já levou metade do favo e amarrou um pano de agradecimento no tronco. Você deixa a outra metade pra ele e leva uma colherada.",
  // rodada 15: dezessete árvores ocas, ao pé de trilha (desde a rodada 16 enchem o fôlego, não a vida)
  "O mel escorre pela casca do tronco oco e pinga nas samambaias. Você raspa um favo com a lâmina da faca.",
  "Um enxame zumbe baixo na rachadura da árvore. Com a mão devagar, você tira um favo pequeno e deixa o resto.",
  "A rainha fez a casa dentro de um raio velho, no meio do tronco. O mel tem um gosto de fumaça que ninguém nunca explicou.",
  "Alguém marcou a árvore com três cortes de machado, o jeito antigo de dizer que o mel é de quem precisa. Você precisa um pouco.",
  "O favo está duro de tão velho, mas o miolo ainda é macio e doce. Você mastiga devagar, sem pressa e sem abelha.",
  "Duas abelhas pousam na sua mão e saem sem picar. Você toma isso por licença e tira um favo do oco.",
  "O vento quebrou o tronco e deixou o mel à mostra, como uma ferida dourada. Dá mais fôlego do que parece.",
  "Uma teia guarda a boca do oco. Atrás dela, o mel quente e grosso e um zumbido de quem trabalha sem folga.",
  "Mel de flor de urze, escuro e quase amargo no fim. Dizem que o vale inteiro cabe numa colherada, e hoje cabe.",
  "A colmeia tem o peso de uma bota cheia quando você a puxa. O favo vem inteiro, e você divide com o mato, por educação.",
  "O oco cheira a cera e a madeira molhada. Você tira o mel com o dedo, que é o único jeito que as abelhas deixam.",
  "Um urso passou antes de você: arranhões fundos na casca e o favo pela metade. Sobrou o bastante pra uma boca só.",
  "Fumaça de lenha verde, três sopros, e o enxame assenta. O mel sai em fios, e o gosto fica na garganta até a próxima trilha.",
  "A casca está lisa de tantas mãos. Muita gente passou por aqui atrás de açúcar, e a árvore ainda dá.",
  "O favo cai no chão e racha. Você pega o pedaço maior e come em pé, com o zumbido ainda em volta dos ouvidos.",
  "Um fio de mel pende do galho como uma corda dourada. Você o enrola no dedo e lambe, e as abelhas fingem não ver.",
  "No tronco, o enxame é um relógio: sobe de manhã, desce de tarde. Você chega na hora de descer e tira um favo.",
  // rodada 16: seis árvores ocas, também ao pé de trilha (enchem o fôlego, não a vida)
  "A árvore oca à beira da trilha tem a rachadura cheia de cera nova. O favo sai macio, e a abelha que sobrou te acompanha por dez passos.",
  "O tronco partido ao meio mostra o favo como um coração dourado. Você corta uma fatia fina e fecha a fenda com barro, pra não escorrer.",
  "As abelhas estão quietas de frio, amontoadas num cacho escuro. Você tira um pedaço da borda do favo sem acordar nenhuma.",
  "Um galho caiu sobre a colmeia e a protegeu da chuva. O mel por baixo está limpo, e a madeira cheira a incenso.",
  "No oco, entre duas teias, o favo brilha como vidro. Você prova, e o doce vem com um fundo de casca de árvore.",
  "Alguém deixou uma colher de pau enfiada no oco, com o cabo gasto de tantas mãos. Você a usa e a devolve ao lugar.",
];

/** 29 ossadas de alce: a nota e XP, e o focinho do crânio aponta o achado ou lugar por descobrir mais perto (`boneReveal`, em `scout.ts`). */
export const OSSADA_NOTES: readonly Note[] = [
  { title: "Alce do inverno longo", text: "A galhada tem catorze pontas, e uma está lascada de pancada em pedra. Quem o caçou deixou o crânio inteiro: respeito, ou medo de que ele levantasse." },
  { title: "Alce de duas mortes", text: "Duas flechas de mãos diferentes entre as costelas, de gente que nunca se encontrou. Cada caçador jurou, depois, que o alce era dele." },
  { title: "Último da manada", text: "As costelas fazem um arco quase inteiro, como o casco de um barco emborcado. A manada foi pro norte; este ficou, e é por isso que a mata ainda lembra dele." },
  { title: "Galhada de bom agouro", text: "Alguém amarrou fitas vermelhas nas pontas. Dizem que quem toca a galhada de uma ossada limpa não erra o próximo tiro. Ninguém nunca contou se funciona." },
  { title: "O alce do mapa", text: "Um alce riscado a carvão no crânio e uma seta pro oeste. A seta aponta pra onde o bicho morreu, não pra onde ele ia." },
  { title: "Ossada com dono", text: "O crânio está virado pra uma pedra de afiar, a uns passos. O caçador deixou a faca ali por um inverno inteiro, em respeito, e a ferrugem ficou no desenho dela." },
  // rodada 15: dezessete ossadas, ao pé de trilha
  { title: "Alce de pata presa", text: "Uma pata ficou presa na raiz e o corpo caiu de lado, sem luta. A ossada está limpa, como se alguém tivesse lavado cada osso antes de ir embora." },
  { title: "Cervo da neve tardia", text: "A galhada ainda carrega um fio de couro velho, de quem tentou prender o bicho vivo. Não prendeu. O fio ficou, e o cervo também." },
  { title: "Costelas de ferrugem", text: "As costelas estão manchadas no lado que olha a trilha, e entre duas delas há uma ponta de flecha enferrujada, cravada no osso. O bicho andou mais um dia com ela no peito." },
  { title: "O alce que dormiu", text: "A coluna está enroscada e a cabeça repousa entre as patas. Morreu dormindo, dizem os caçadores, e por isso ninguém levou a galhada." },
  { title: "Chifres de dois invernos", text: "Duas galhadas, de dois alces diferentes, empilhadas no mesmo ponto. Alguém trouxe a segunda de longe, pra fazer companhia à primeira." },
  { title: "Ossada com pegada", text: "Ao lado do crânio, a marca funda de uma bota no barro seco, de quem ficou parado muito tempo. A pegada nunca se encheu de água. Nem a chuva quer pisar ali." },
  { title: "Fêmea de cabeça baixa", text: "O crânio de uma fêmea, sem galhada, voltado pro lado onde a manada sumiu. A trilha desvia dois passos pra não pisá-la." },
  { title: "Ossada da lança", text: "Uma ponta de lança de pedra entre as vértebras, de um povo que andava aqui antes da estrada. O alce morreu há muito mais tempo do que parece." },
  { title: "Galhada pendurada", text: "O crânio está num galho baixo, preso por uma tira de tripa, e a galhada balança com o vento. Quem o pendurou quis que o bicho continuasse olhando o vale." },
  { title: "O último passo", text: "Os ossos das patas estão em fila, como se o alce tivesse morrido no meio de um passo. A fila aponta pro leste e termina num toco." },
  { title: "Alce de olhos riscados", text: "Dois círculos de carvão em volta das órbitas, desbotados pela chuva. Um caçador fez o que sabia pra pedir desculpa a um animal." },
  { title: "Crânio de caça perdida", text: "Há um furo limpo na testa, de virote bem mirado, e nada mais. Quem atirou nunca achou a presa: o alce andou três dias e caiu aqui." },
  { title: "Ossada do atalho", text: "Os ossos formam um traço reto rumo à trilha, como uma seta. Foi por ali que o alce fugiu de uma matilha, e a trilha nasceu por onde ele passou." },
  { title: "Alce de musgo", text: "O musgo enche as costelas por dentro, verde e fofo, e a galhada fica de fora, branca. Parece um barco velho afundado na terra." },
  { title: "A ossada e o corvo", text: "Um corvo velho vigia a galhada de um galho próximo e não sai da frente quando você chega. Alguém o deixou de guarda, e ele ainda não foi dispensado." },
  { title: "Mãe e cria", text: "Dois crânios lado a lado, um pequeno e um grande, mortos no mesmo inverno. Alguém empilhou pedras redondas em volta, sem dizer uma palavra." },
  { title: "Alce de fita azul", text: "Uma fita azul amarrada numa ponta da galhada, desbotada até quase branca. As vermelhas são de bom agouro. A azul é de quem perdeu alguém, e ninguém explica a cor." },
  // rodada 16: seis ossadas que apontam (o focinho do crânio mostra o achado ou lugar por descobrir mais perto, a 40 a 150 m: `boneReveal` em `scout.ts`)
  { title: "Alce de galhada torta", text: "Um lado da galhada cresceu dobrado, preso numa forquilha quando o bicho ainda era novo. Ele viveu assim, de cabeça torta, e os caçadores o respeitaram por isso." },
  { title: "Alce do primeiro gelo", text: "O gelo pegou o bicho em pé. Os ossos ficaram na posição mesmo depois do degelo, como uma estátua que alguém esqueceu de desmontar." },
  { title: "Crânio de três buracos", text: "Três furos limpos no osso, de três virotes de três mãos diferentes. O alce levou os três e ainda andou até aqui, e é isso que os caçadores contam quando querem calar uma discussão." },
  { title: "O alce da linha", text: "Os ossos formam uma linha comprida no chão, como se o bicho tivesse querido atravessar o mato de uma vez. Nenhuma ponte, nenhum rio: só o mato e o fim da linha." },
  { title: "Alce da neve funda", text: "A neve funda o prendeu e a mata fez o resto. Na primavera sobraram os ossos e um ninho de pássaro dentro do crânio, que ninguém tira." },
  { title: "Alce de pelo claro", text: "Um tufo de pelo branco ainda preso a uma lasca de costela, raro num alce da mata. Quem passa por aqui toca de leve, pra ver se é de verdade, e é." },
];

/**
 * A nota "história concluída" de cada cadeia (ver `chains.ts`): amarra os três elos e o achado do fim. O texto fala
 * de quem os leu na ordem; quem chega ao achado por fora não a recebe.
 */
export const FIM_NOTES: Readonly<Record<"irmao" | "pescadora" | "guarda", Note>> = {
  irmao: {
    title: "História concluída: o remo do irmão",
    text: "A irmã guardou a aljava e esperou o jantar. A viajante largou o alforje no caminho e seguiu a seta até o esconderijo. O irmão ficou do lado de lá do lago, contando os dias com nós no cabo do remo, e a cova de pedras na beira é o que sobrou da conta. O remo voltou pra terra, e quem o trouxe sabe agora que ninguém precisa mais esperar.",
  },
  pescadora: {
    title: "História concluída: o anzol da pescadora",
    text: "O pescador soube que a mulher tinha ido atrás do que a rede não pegou, e que o alforje dela ficou preso na raiz. O mapa levou ao esconderijo, onde ela guardava o que o rio devolveu, e o esconderijo levou à pedra que brilha de noite. A última palavra dela estava riscada ali com um anzol de osso: era pra ele, e agora alguém a leu por ele.",
  },
  guarda: {
    title: "História concluída: a carta do soldado",
    text: "O desertor largou a farda e a aljava pra não obedecer, e o soldado que foi ver a fumaça não voltou. O alforje dele levou ao esconderijo do guarda, onde estava o mapa do que o capitão escondia: uma estátua sem rosto e uma fenda no muro. Dentro da fenda, a última ordem do Forte. A guarnição não sumiu: foi trocada, e agora a carta prova.",
  },
};
