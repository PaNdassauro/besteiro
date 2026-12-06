/**
 * Notas do diário: páginas de diário, lápides, inscrições e a carta de Ilse. Só dados; `story.ts`
 * guarda quais o besteiro já leu (`Story.notes`) e `journalNotes` as devolve na ordem em que foram lidas.
 * O id das notas de achado é `<tipo>.<id do achado>`.
 */
import { ALFORJE_NOTES, ALJAVA_NOTES, ESCONDERIJO_NOTES, FIM_NOTES, JIRAU_NOTES, OSSADA_NOTES } from "./minorLore";

export type Note = { title: string; text: string };

/**
 * Inscrições dos marcos de beira de vale (`WAYMARKS`, id = índice): `marco.<i>`. Ler dá a nota e um pouco de XP.
 */
export const MARCO_NOTES: readonly Note[] = [
  { title: "Menir da beira oeste", text: "Riscado no menir, em três mãos: “Aqui a neve chegou primeiro.” “Aqui chegou o lobo.” “Aqui ninguém mais chegou.”" },
  { title: "Couro do vigia da serra", text: "Num couro esticado, em carvão: “Troco pele por sal. Se eu sumir, o sal é de quem achar. Não me procurem pelo pico.”" },
  { title: "Muro sem teto", text: "No que restou do muro: “Cada pedra veio a pé do Forte. Cada uma custou um dia. Nenhuma custou o que custou a primeira baixa.”" },
  { title: "Lápide do coveiro", text: "Na pedra, mais fundo que o resto: “Cavei trinta e uma. A de baixo é a minha. Deixei a pá virada pro vale, caso alguém precise.”" },
  { title: "Pano do moledro sul", text: "No pano preso ao mastro, ainda legível: “Quem ergue um moledro jura voltar pra desmanchar. Este ninguém desmanchou.”" },
  { title: "Pé da estátua sem nome", text: "Na base: “Ele não teve nome porque pediu que não tivesse. Pediu que o vale lembrasse do que ele guardava. O vale esqueceu.”" },
  { title: "Marco do fim do mapa", text: "Nas pedras, em letras gastas: “Daqui pra lá o mapa velho acaba. O que vem depois foi riscado por quem tinha medo.”" },
  { title: "Varal do caçador de ninhos", text: "Entre as caveiras de lobo, um couro riscado: “Contei sete ninhos de dragão. O inverno longo levou quatro. Os outros eu não conto mais.”" },
  { title: "Menir das duas estradas", text: "Dois sulcos em cruz, um que diz “ir” e outro que diz “ficar”. O vento gastou o de “ficar” até quase sumir." },
  { title: "Muro da guarda da cinza", text: "Gravado no alto do muro: “Quando a luz do cume apagar, descem as brasas. Quando as brasas descerem, desce o dragão.”" },
  { title: "Lápide da pastora", text: "Na pedra: “Aqui jaz quem foi atrás da ovelha que faltava ao pastor da nascente. Achou. Não voltou.”" },
  { title: "Pé da estátua do capitão", text: "Na base, em letra miúda: “Quem esculpiu este homem nunca o viu. Quem o viu não voltou pra esculpir.”" },
  { title: "Pano do moledro da encruzilhada", text: "No pano do moledro, em letra firme: “Daqui ao rio são cem passos e uma dúvida. Quem não duvida, molha o pé.”" },
  { title: "Menir do desfiladeiro", text: "Cravado na rocha do menir: “Última vista do vale. Quem sobe daqui perde a conta dos dias e ganha a conta da respiração.”" },
  { title: "Lápide do tropeiro sem carga", text: "Na lápide, lisa de tantas mãos: “Carregou o que lhe deram e largou o que lhe pediram. Descansa sem peso.”" },
  { title: "Estátua da balança", text: "Na base, riscado a prego: “Ela segurava a balança. Alguém levou o prato; ficou o peso, que não pesa nada.”" },
  { title: "Muro do celeiro caído", text: "No pedaço de muro que sobrou: “Aqui havia um celeiro. A colheita foi pro Forte e o Forte não mandou recibo.”" },
  { title: "Varal do atalho da serra", text: "Num couro do varal, entre as peles: “Atalho da serra: três horas a menos e um tornozelo a mais. Combine com o seu.”" },
  { title: "Fogo do caçador de mata fechada", text: "Na pedra do fogo, em carvão: “Mantenho a fumaça acesa pra quem se perde. Quem me procura não precisa de mapa, só de nariz.”" },
  { title: "Árvore descascada", text: "Cortado no tronco claro da árvore morta: “Descasquei até o osso pra que me vissem de longe. Ninguém olhou pra cima.”" },
  { title: "Totem de caveiras", text: "No poste, entre as caveiras de lobo: “Cada uma é de um que desceu à vila. O poste avisa ao próximo que a mata tem dono.”" },
  { title: "Brasa do guarda-mata", text: "Na lenha empilhada: “Acendi no dia em que a trilha sumiu. Se a brasa apagou, ande até a próxima fumaça.”" },
  { title: "Árvore do desertor", text: "Riscado fundo na casca clara: “Subi aqui pra ver o forte. Vi só mais mata, e fiquei.”" },
  { title: "Totem da serra", text: "Na base do poste, em pedras brancas: “Quem passa de joelhos pro norte é ouvido. Quem passa de pé é contado.”" },
];

/** Riscos das pedras riscadas (miúdos de tipo `pedra`): `pedra.<n>`, n = ordem entre as pedras de `minors()`. */
export const PEDRA_NOTES: readonly Note[] = [
  { title: "Contagem riscada", text: "Riscos de quatro em quatro, trinta e duas fileiras. A última está pela metade." },
  { title: "Aviso de lobos", text: "Rabiscado fundo: “Lobos de manhã na crista. De tarde, no vale. De noite, em todo lugar.”" },
  { title: "Dívida na pedra", text: "“Devo doze moedas ao ferreiro e uma desculpa ao burro.” Embaixo, em outra letra: “O burro perdoou.”" },
  { title: "Mão pequena", text: "O contorno de uma mão pequena, gravado no musgo da pedra. Dentro dele, uma palavra só: “fica.”" },
  { title: "Seta pra água", text: "Uma seta e uma palavra: “água.” A seta aponta uma encosta seca. Quem riscou mentia, ou chegou tarde." },
  { title: "Reza curta", text: "“Que a brasa do cume não desça no meu tempo.” Embaixo, mais velho: “Nem no meu.”" },
  { title: "Marca de caçador", text: "Três pontos em triângulo, a marca de um caçador de peles. Quem a vê sabe que ali a caça foi limpa e é hora de passar de largo." },
  { title: "Receita de bota", text: "“Casca de bétula, sal e cera: serve pra bota, pra corda e pra ferida. Pra saudade, nada.”" },
  { title: "Relógio de sol torto", text: "Um círculo com uma haste, riscado na pedra. Marca a hora certa só no dia em que o dia e a noite se igualam, e quem riscou sabia." },
  { title: "O que o rio diz", text: "“O rio sobe quando o lago esquece.” Ninguém sabe o que isso quer dizer, mas todo mundo que passa risca embaixo." },
  { title: "Nome raspado", text: "Um nome raspado a faca e, por cima, de outra mão: “não precisa.”" },
  { title: "Conta de dragões", text: "Sete riscos, cinco cortados. Embaixo: “faltam dois. ou faltam sete. depende de quem conta.”" },
  { title: "Pedra de espera", text: "“Esperei aqui três dias por um amigo. No quarto, comi a comida dele.”" },
  { title: "Três pegadas", text: "Duas pegadas gravadas lado a lado e uma terceira, menor, atrás. Ninguém sabe se é aviso ou despedida." },
  { title: "Bilhete pra quem lê", text: "“Se está lendo isto, você está perdido ou também é curioso. De todo jeito, bem-vindo.”" },
  { title: "Primeira neve", text: "“Aqui a primeira neve cai doze dias antes que no Vau.” Embaixo, outra letra: “E a última derrete doze depois.”" },
  { title: "Contagem de passos", text: "Cada risco é um passo até a água mais perto, com o número ao lado: “duzentos e doze.” Alguém contou, voltou pra riscar de novo e não confiou na própria conta." },
  { title: "Pedra do vau seco", text: "Uma linha de riscos de alturas diferentes, cada um com uma data. O mais alto é de uma cheia que ninguém mais lembra; o mais baixo, de ontem, e foi riscado com pressa." },
  { title: "Sombra de meio-dia", text: "Um X fundo na rocha e, ao redor, círculos que se apagam: onde a sombra do menir cai ao meio-dia no solstício. Quem riscou esperou doze anos pra acertar." },
  { title: "Pedra do cansaço", text: "Riscos curtos em fileira e, no fim, o desenho de uma bota: a conta de quanto custou chegar até aqui. O último risco foi apagado com a palma da mão." },
  { title: "Pedra do sopro", text: "Um círculo com um ponto no meio e a palavra “vento”, riscada três vezes por mãos diferentes. Nenhuma concorda sobre a direção." },
  { title: "Recibo de pedra", text: "“Recebi de um viajante uma moeda, um aviso e esta pedra pra guardar. Devolvo tudo menos a pedra, que ninguém quis.”" },
  { title: "Distância ao pouso", text: "“Daqui ao próximo teto: um dia a pé, ou dois se a perna for a minha.”" },
  { title: "Ovelha de cinco patas", text: "Uma ovelha riscada com cinco patas. Embaixo, uma palavra só: “contei.”" },
  { title: "Troco de sal", text: "“Pago em sal o que devo em prata. O sal é de verdade; a prata, nunca foi.”" },
  { title: "Fila de nomes", text: "Doze nomes em fila, nove riscados. O último, ainda inteiro, é o de quem riscou os outros." },
  { title: "Marca de chuva", text: "Um risco por temporal, desde antes da estrada. A pedra já está mais baixa que o chão em volta." },
  { title: "Receita de fogueira", text: "“Graveto seco embaixo, verde em cima e paciência no meio. É a paciência que acende.”" },
  { title: "Aposta perdida", text: "“Apostei com o cunhado que o rio secava. O rio secou. O cunhado também, de tanto rir.”" },
  { title: "Seta pro sul", text: "Uma seta grande pro sul e, em letra miúda, “não vá, é pior.” A seta aponta pra onde o autor foi." },
  { title: "Nota sem pauta", text: "Uma nota musical riscada com capricho, sem pauta. Quem a vê passa assobiando sem perceber." },
  { title: "Preço do pão", text: "“Pão: dois cobres. Pão duro: um. Pão que o lobo roeu: de graça, e ainda tem queixa.”" },
  { title: "Volto antes do escuro", text: "“Volto antes do escuro.” Embaixo, em outra letra e mais recente: “o escuro voltou antes.”" },
  { title: "Peso da pedra", text: "“Carreguei esta pedra até aqui só pra ter onde escrever que ela pesa.”" },
  { title: "Contagem de corvos", text: "Corvos riscados como cruzes: dezessete. Embaixo: “e um que só olhava.”" },
  { title: "Marca de ferreiro", text: "Um martelo cruzado com um prego, a marca de uma forja do Vau. Quem a lê sabe que o ferro dali não enferruja nem perdoa." },
  { title: "Frio de março", text: "“Março matou meu cavalo e a minha vontade de falar de março.”" },
  { title: "Pra quem esperar", text: "“Se eu não voltar até a lua cheia, vendam a mula. A mula sabe o caminho e não conta.”" },
  { title: "Lenha contada", text: "Pilhas de risquinhos, cada pilha uma carga de lenha. A última está incompleta e riscada por cima, com raiva." },
  { title: "Remendo", text: "“Remendei a bota, a rede e o telhado. O resto fica pra quem tiver tempo.”" },
  { title: "Hora do sino", text: "Um sino riscado e, ao lado, três horas. Quem seguiu o horário chegou em casa; quem leu a pedra, também." },
  { title: "Dívida de vento", text: "“Devo ao vento um chapéu e uma desculpa. O chapéu ele guardou.”" },
  { title: "Nome apagado", text: "Um nome riscado fundo e depois raspado, com cuidado, até sobrar um sulco liso. Quem raspou escreveu embaixo, bem pequeno: “Desculpa.”" },
  { title: "Pegadas contadas", text: "Riscos curtos em duas colunas, uma de “passou” e outra de “voltou”. A primeira tem trinta e quatro; a segunda, trinta e três." },
];

/** Laços de caçador (miúdos de tipo `laco`): `laco.<n>`, n = ordem entre os laços de `minors()`. Só XP e a nota. */
export const LACO_NOTES: readonly Note[] = [
  { title: "Laço de coelho", text: "Um laço de crina na ponta do galho, armado na altura de um coelho. Um bilhete preso: “Se pegou alguma coisa, é sua. Se pegou o dono do laço, avise a vila.”" },
  { title: "Laço da raposa", text: "Corda trançada com três cabelos de cores diferentes. No nó, a marca de quem armou: uma letra só. Embaixo, riscado: “Raposa não cai duas vezes. Eu caí três.”" },
  { title: "Laço sem dono", text: "Armado há tanto tempo que a corda virou raiz. O galho cresceu em volta e agora segura o laço sozinho. Nenhum bicho passou, e o caçador também não voltou." },
  { title: "Laço do contrabandista", text: "O laço é só desculpa: embaixo dele, enterrada rasa, uma lata vazia com um “obrigado” riscado. Quem passava fingia caçar enquanto trocava mercadoria." },
  { title: "Laço torto", text: "O nó está ao contrário e o galho, dobrado pro lado errado. Quem armou aprendeu a caçar de ouvir falar. Ao pé, pegadas de lobo: o lobo aprendeu melhor." },
  { title: "Laço do menino", text: "Um laço pequeno, feito com a corda de um chapéu. No galho, uma mão desenhada e a frase: “Pra pegar o dragão.” Ninguém riu quando ele armou, e o laço ainda está aqui." },
];

/** Marcas de batedor (miúdos de tipo `marca`): `marca.<n>`, n = ordem entre as marcas de `minors()`. Só XP e a nota. */
export const MARCA_NOTES: readonly Note[] = [
  { title: "Marca do batedor cansado", text: "Três varas amarradas e uma fita presa no alto: “Cheguei até aqui sem mapa. Daqui pra frente, me siga ou me esqueça.” Entre as pedras, um nó de corda e nenhuma moeda." },
  { title: "Marca de água", text: "No montinho de pedras, um traço de carvão e uma gota desenhada. Quem marcou achou água a uma hora dali e esqueceu de dizer em que direção." },
  { title: "Marca do rumo errado", text: "As três tiras de pano apontam pra lados diferentes, e a do meio, a única de verdade, aponta pro oposto da trave. Um dos dois mente. O batedor dizia que era sempre o pano." },
  { title: "Marca da última contagem", text: "Doze pedras empilhadas, uma por noite dormida. A décima terceira caiu ao lado, e nenhuma noite foi riscada depois dela." },
  { title: "Marca do rebanho", text: "Um nó de lã na ponta da trave: “Aqui passou o pastor com as ovelhas, e três ficaram pra trás. Quem achar, fique com a metade.”" },
  { title: "Marca da mata fechada", text: "Um poste, uma trave e três tiras de pano escuro: o batedor marcava assim os trechos onde não se vê o céu. Ao pé, o aviso: “Aqui a bússola mente. A trilha, mais ainda.”" },
];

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
  "cova.20": {
    title: "Pedra do náufrago",
    text: "Riscado na pedra: “O lago não devolve. Eu também não devolvi o que levei.” Embaixo, em carvão: “Contei os dias com nós no cabo do remo. Perdi a conta no sétimo.”",
  },
  "ruina.9": {
    title: "Inscrição da sentinela",
    text: "No muro caído: “Aqui a guarnição jurou guardar a estrada.” A estátua não tem rosto: o escultor nunca viu o capitão. Atrás dela, o muro tem uma fenda do tamanho de uma mão, escura e vazia.",
  },
  "ruina.21": { title: "Inscrição da atalaia", text: "Na pedra gasta: “Atalaia da Cinza. Quem acende a luz avisa o vale. Quem apaga também.”" },
  "carta.ilse": {
    title: "A carta de Ilse",
    text: "“Hakon, desça pro jantar. Se não descer, procure a cabana do Ermitão da Serra, a oeste da vila: lá ficou o mapa velho do nosso pai. Peixe e saudade, Ilse.”",
  },
  ...Object.fromEntries(MARCO_NOTES.map((n, i): [string, Note] => [`marco.${i}`, n])),
  ...Object.fromEntries(PEDRA_NOTES.map((n, i): [string, Note] => [`pedra.${i}`, n])),
  ...Object.fromEntries(LACO_NOTES.map((n, i): [string, Note] => [`laco.${i}`, n])),
  ...Object.fromEntries(MARCA_NOTES.map((n, i): [string, Note] => [`marca.${i}`, n])),
  ...Object.fromEntries(ALJAVA_NOTES.map((n, i): [string, Note] => [`aljava.${i}`, n])),
  ...Object.fromEntries(JIRAU_NOTES.map((n, i): [string, Note] => [`jirau.${i}`, n])),
  ...Object.fromEntries(OSSADA_NOTES.map((n, i): [string, Note] => [`ossada.${i}`, n])),
  ...Object.fromEntries(ALFORJE_NOTES.map((n, i): [string, Note] => [`alforje.${i}`, n])),
  ...Object.fromEntries(ESCONDERIJO_NOTES.map((n, i): [string, Note] => [`esconderijo.${i}`, n])),
  "fim.irmao": FIM_NOTES.irmao,
  "fim.pescadora": FIM_NOTES.pescadora,
  "fim.guarda": FIM_NOTES.guarda,
  // o fim das cadeias dos miúdos: as notas dos achados finais conversam com a cadeia sem depender dela
  "altar.4": {
    title: "Pedra da Última Palavra",
    text: "De dia os sulcos só mostram, riscada por cima com a ponta de um anzol, uma palavra: “volte.” Quem a riscou queria ser lido por uma pessoa só.",
  },
};

export const noteIds = (): string[] => Object.keys(NOTES);
