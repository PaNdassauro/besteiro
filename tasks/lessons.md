# Lições

- **Regex com `re.S` e `.*` guloso numa substituição de arquivo inteiro apaga do ponto até o último match do
  arquivo.** Em edição de código, troque texto exato (Edit) ou use `.*?` com âncora de uma linha só. E faça
  commit do trabalho em andamento antes de mexer em lote: arquivo novo fora do git não tem volta.
- **Screenshot no swiftshader**: o mundo leva ~10–20 s pra gerar e compilar os shaders. Espere `window.__fps`
  aparecer antes de fotografar, e uma página por vez (três em paralelo estouram o tempo).
- **`?at=x,z` põe o besteiro ali sem passar pela colisão**: escolha pontos de vista na estrada, senão a câmera
  nasce dentro de uma paliçada.
- **Defeito de imagem que depende do lugar: meça antes de teorizar.** O "céu preto no lago" levou quatro
  hipóteses erradas (sol, névoa, serra, mata) até eu esconder os filhos da cena um por um num script
  (`scene.children[i].visible = false` + print): era a fita do rio passando 1 m acima do lago e tapando a
  câmera. Regra: na segunda hipótese errada, bisseção por objeto.
- **Galeria de prints sai de uma cópia congelada** (`git worktree add --detach` + link do `node_modules`, outra
  porta), não do servidor de desenvolvimento em que estou editando: um import de módulo ainda inexistente
  derrubou dois prints no meio da galeria.
- **`pkill -f padrão` casa com o próprio comando do shell** quando o padrão aparece na linha: mata o shell
  (saída 144). Mate pelo PID da porta (`ss -ltnp`) ou rode o `pkill` sozinho.
- **Meio-tom em ASCII é chiado.** Glifo cheio (`# @ %`) em área grande nunca parece cinza, parece ruído. O que
  funcionou: polaridade por célula (clara = papel com marca de tinta; escura = tinta com marca de papel), rampa
  só de marcas leves, preto e branco chapados nas pontas.
- **Mudar regra de jogo quebra teste de propósito**: troque a asserção e o nome do teste na mesma hora, dizendo a
  regra nova, em vez de afrouxar o intervalo.
- **"Caiu o desempenho" sem número de antes não é regressão, é palpite.** Gastei cinco hipóteses (tochas, sombra,
  HUD com `mix-blend-mode`, carga da máquina, alvo grande) até servir o commit anterior numa cópia congelada e
  medir os dois lado a lado: o anterior era igual. Regra: antes de procurar o culpado, meça a linha de base no
  mesmo aparelho e com o mesmo script.
- **Medir WebGL no swiftshader**: `gl.finish()` não espera o desenho (deu 10 ms num quadro de 1,5 s) e o perfil de
  CPU mostra a thread principal ociosa. O que mede de verdade é um `gl.readPixels` de 1 pixel depois de cada
  `renderer.render`, e `renderer.info.render` logo depois do passe de cor. Contar `requestAnimationFrame` mede a
  apresentação, não o JavaScript: `window.__fps` do jogo pode dizer 28 com a tela trocando 1 vez por segundo.
- **Print de vários lugares em lote**: um navegador por print, com limite de tempo em cada espera
  (`goto`, `waitForFunction`, `screenshot`) e `try/catch` por print. Uma página presa não pode levar a galeria.
- **Tom do filtro se escolhe com três vistas, não uma**: campo aberto, mata fechada e vila, mais uma de noite.
  O ajuste que deixava a largada linda (exposição 2,4) estourava o chão em papel liso e a mata em bloco preto.
- **Trocar um glifo do mapa pode colidir com letra de lugar ou com glifo usado em teste** (`A` do acampamento,
  `#` do marcador de teste): procure o caractere no módulo e nos testes antes.
- **"Tela coberta por uma superfície escura" em três prints: era eu dentro de um pinheiro**, não o LOD nem o céu
  do subagente (que eu já ia culpar). `?at=` ignora colisão e o ponto que escolhi ficava a 1,2 m de um tronco.
  A bisseção (esconder os filhos de `outdoors` um a um) apontou as props; listar as árvores mais perto da câmera
  fechou em um minuto. Regra: ponto de vista de print sai de `tools/vista.ts` (sem copa em cima, sem tronco no
  caminho), e antes de culpar mudança alheia, medir onde a câmera está.
- **Mas o print ruim achou um defeito de verdade**: a saia de baixo do pinheiro caía a 1,2 m do chão e o tronco só
  bloqueia 0,38 m: quem encostava numa árvore ficava debaixo de um guarda-chuva fechado. Corrigido na forma
  (tronco livre até 2,75 m, escala mínima 0,85) e travado por teste ("copa acima do olho"). Regra: o que se
  atravessa ou se anda por baixo não pode ter malha na altura do olho, do menor ao maior tamanho.
- **Passe de cor e passe de geometria têm de desenhar o mesmo lado da face.** Cor com face única e normal com
  face dupla dão profundidade de parede onde a cor mostra o céu (`ObraPass.normalFor`).
- **Print de estado curto, forçado pelo `__game`: force a causa, não o efeito.** Pra ver o anel do esmagão escrevi
  `blow = "esmagao"` no guardião a cada quadro e o anel não apareceu; concluí que podia estar quebrado. Não estava: a
  simulação recalcula `blow` a partir de `swings` no passo seguinte. Com `swings = 2` o anel saiu no primeiro print.
  Regra: antes de forçar um campo, ver quem o escreve; forçar a entrada que a regra lê.
- **"Mancha" num print pode ser a cena, e não o filtro.** Dois críticos leram o bandido a um metro da câmera como
  "pedra com fiapos vermelhos". Antes de mexer no filtro, olhar o que está naquele ponto (distância dos atores à
  câmera). E print de combate se tira com o inimigo a 6–12 m, não em cima do jogador.
- **Atalho de depuração também passa pela regra.** O `?mid` escrevia `found` e `gold` direto e os críticos viram a
  costura (achado sem prêmio, 0 de XP depois de três lobos). Cenário de print mora em `src/lib`, chama as funções
  de verdade e tem teste.
- **Crase em comentário de GLSL dentro de template string fecha a string.** O erro aparece como `';' expected`
  numa linha de comentário. Sem crase em shader embutido.
- **Limite de uso no meio de uma rodada de subagentes**: parar os que estão rodando, dizer ao usuário o que ficou
  pronto, e retomar cada um com mensagem (o contexto deles fica guardado) em vez de lançar de novo.
- **Mesmos críticos, rodada a rodada**: retomar o subagente da rodada anterior e pedir que confira, no print ou no
  código, cada ponto que a tabela diz ter feito. Eles desmentem a tabela (aconteceu em todas as rodadas).
- **Mudou a curva de tom? Refazer o print de tudo o que foi desenhado na curva antiga.** A fumaça e a lona da
  carroça foram desenhadas com a curva larga; com a curva dura do dia a fumaça virou um poste listrado (topo claro
  e barriga escura de cada tufo) e a lona, na sombra da mata, virou tinta. Coisa pequena que precisa de um tom
  certo vai numa malha sem luz, com o tom escolhido contra as duas curvas (e teste que diz isso).
- **Com curva dura, a maior massa lisa de cada print é o primeiro defeito a procurar.** A encosta em sombra virava
  meia tela preta e eu passei três rodadas ajustando glifo. O conserto foi dar forma à massa (curvas de nível
  presas ao mundo), não clarear a cena.
- **Padrão de tela preso ao mundo, e sem depender da normal.** A primeira ideia de hachura (riscos morro abaixo,
  pela normal) quebrava com normal suave: a coordenada do risco depende da posição vezes a direção, e longe da
  origem qualquer variação da normal embaralha tudo. Altura do mundo não tem esse problema e não nada com a câmera.
- **Coisa com direção (fumaça no vento) se fotografa de lado.** Os dois primeiros prints da pluma foram tirados
  quase na linha do vento: de ponta, qualquer pluma é uma coluna, e eu quase refiz a forma à toa. Calcular o ponto
  de vista a partir do vento.
- **A nota do `tools/vista.ts` é custo (menor é melhor) e não vê o fundo.** Ponto sem copa nem tronco pode olhar
  pra uma parede de vale. Pra print de marco de beira, conferir o que há atrás do alvo.
- **Medida que eu mesmo escolho mede o que me convém.** "Distância até a coisa mais próxima" contava cada casa e
  cada peça de marco; o crítico refez a conta de cabeça com o que paga e deu o triplo. Antes de travar uma medida
  em teste, perguntar "o que conta como um?" a quem vai cobrar, e deixar o tipo de cada ponto visível no relatório.
- **Efeito de tela se julga de perto, de longe e andando; eu só olhei de longe.** A hachura ficou bonita na serra
  a 300 m e virou "chuva" e "tela com defeito" na parede a 15 m, onde as curvas abrem em leque pro ponto de fuga.
  E tinha um bug (normal no espaço errado) que print parado não mostra: quem achou foi a leitura do código.
- **Subagente calibra contra o que ele consegue medir.** Pedi "teste que falhe se a linhagem virar passeio"; o
  bot é perfeito, então o agente inflou o dano do dragão até o bot suar (×2,4 no segundo dragão). O pedido tinha de
  dizer quem é o jogador do teste (um bot com atraso e erro), e o teto de dano por golpe.
- **Dois críticos pedindo o oposto (fumaça em tinta × não confundir com a copa) se resolve vendo onde a coisa
  aparece**: a pluma passa da copa, então em tinta ela recorta contra o céu. Em meio-tom, cinco de cinco não acharam.
- **Sinal que não aparece: medir se ele chega ao fim do filtro antes de mexer na forma.** O lobo foi reprovado cinco
  rodadas por "não ter olho de longe" e eu mexi em tamanho, escala e silhueta. Medindo (`window.__view`), o olho
  estava lá, do tamanho certo; quem o apagava era outra regra do filtro (o aro de papel zerava o acento em volta da
  figura). Regra: quando um elemento "não se lê", primeiro provar em que passe ele some (cena → PREP → MATCH → FINAL).
- **Crítico que confere o próprio pedido: dar a ele o print do caso que ele citou, e não um parecido.** Três vezes
  um item voltou como "não" porque o print da galeria não mostrava a mudança (lobo de costas, fita fora do quadro).
- **Ajudante que afina número afina pro perfil que o teste mede.** A curva do dragão saiu calibrada só pro jogador
  que limpou o vale; o piso de dano que consertou isso apagou a loja. Pedir sempre a medida em pelo menos dois perfis
  (o mais fraco que termina a missão e o mais forte) e uma checagem de "o que este número torna inútil?".
- **`gh pr edit --body-file` falha neste repositório** (GraphQL de Projects clássico): usar
  `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -F body=@arquivo`.
- **Print que serve de prova tem de provar que o alvo está no quadro.** O 41 ("lobos de longe") foi julgado por três
  rodadas e os lobos estavam atrás das árvores: as manchas no campo eram moitas. Antes de mandar um print a um
  crítico, projetar o alvo na tela (`matrixWorld` → coordenada de pixel) e conferir que não há nada na frente.
- **Substituição por fatia: conferir a ordem e o tamanho da fatia antes do `replace`.** Um `s.replace(s[a:b], novo)`
  com `b < a` troca a string vazia e insere `novo` entre todos os caracteres (o arquivo foi a 800 mil linhas). Usar
  `assert 0 <= a < b` e `assert s.count(alvo) == 1`, e mandar a saída do `tsc` pra arquivo.
- **Mudar a ordem de um sorteio muda todo print que depende dele.** Mover as matilhas deslocou os bandidos e o print
  do forte ficou sem inimigo por uma rodada. Depois de mexer em quem nasce onde, reconferir o alvo de cada print.
- **"Escuro demais" tem três donos: albedo, luz e sombra projetada.** Subi o albedo do chão da mata duas vezes sem
  efeito; era o mapa de sombra. Antes de mexer, apagar um de cada vez e ver qual muda o quadro.
- **Alcance de sinal é coisa medida em print, não desejada.** Os miúdos estavam com 24–32 m de alcance na medida de
  densidade; projetando o sinal na tela, a 25 m ele tem 3 colunas e não se distingue. Todo número de "se vê a X m"
  precisa de um print a X m com a caixa do alvo conferida.

## Rodada 10 (filtro, sombra, medida)
- **Diagnóstico de crítico é hipótese.** A besta preta no sol baixo "era o limiar de dia": medi, o fator de dia era 1,0. A causa era outra (a compensação do chão não valia pra classe "besta"). Antes de mexer na linha apontada, imprima o valor.
- **Em 1 bit, sumir aos poucos é rarear, não clarear.** Baixar o tom de um ponto de sombra não o apaga: a rampa ainda escolhe ".". Pra sumir com a distância, baixe a PROBABILIDADE do ponto (limiar do hash preso ao mundo).
- **Preto liso onde devia ter traço: confira os portões de distância.** A curva de nível não entrava no paredão porque ele estava a menos de 3 m e o portão era 0,6 × `near`. Dois prints com `?tune=` (um desligando cada suspeito) acharam em minutos.
- **Exceção numa medida é modelo otimista.** "O farol passa da copa, então a mata não o tapa" deu 4,6% de chão sem nada à vista; com a geometria certa (a mata tapa o trecho do raio abaixo da copa, pra todo sinal) deu 16,6%. Regra pra todos em vez de bandeira pra um.
- **Dividir malha pra economizar um passe custa nos outros.** Separar quem projeta sombra subiu de 727 pra 1.071 malhas em cor e geometria (todo quadro) pra aliviar o passe de sombra (de vez em quando). Atributo por instância + material de profundidade próprio resolve sem malha a mais. Conte chamadas de desenho por pose (`renderer.info`, `autoReset = false`) antes e depois.
- **Crase em comentário de GLSL quebra o arquivo** (o shader é template string). Já estava anotado e repeti: ao editar shader por script, procure crase no texto novo antes de gravar.

## Rodada 11 (trilha, pontos de sombra, levas em paralelo)
- **Marca cujo contraste depende da luz se desenha onde o tom final é conhecido.** A trilha era terra escura no albedo do chão: tinta sobre papel ao sol, mas tinta sobre tinta na sombra, e três críticos a leram como vala, rio ou sombra. O albedo não sabe se ali vai dar papel ou tinta; o filtro sabe. Trilha agora é desenhada no filtro (miolo em papel, beira em traço), a partir de um campo de distância.
- **Sinal que conta na medida precisa de teste de que se vê.** 821 dos 990 sinais eram pontos de trilha, contados a 8 m sem nenhum print provando contraste. A medida ficou "boa" com um sinal que ninguém enxergava. Todo tipo novo de sinal entra na medida junto com o print dele.
- **Textura que enche uma massa é chiado.** Os pontos de sombra faziam sentido como grão; enchendo meia tela de tinta, liam como céu estrelado. Só na beira da sombra (8 leituras num anel procurando chão ao sol) viram penumbra, e a massa volta a ser massa.
- **Traço de uma amostra some no casamento de glifo.** Com uma amostra de largura, "nenhuma marca" custa menos que qualquer glifo deslocado, e metade das células da beira da trilha saía vazia. Duas amostras centradas na beira resolvem. Antes de culpar a falha proposital (duty), confira se o glifo vazio não está ganhando.
- **Quando uma calibração falha com duas mudanças juntas, separe antes de voltar tudo.** O conserto do rasante e o bot novo entraram juntos; a busca não fechou e os dois saíram. O crítico de sistemas apontou depois: quem facilitou a luta foi o bot, não o rasante. Uma mudança por medida.
- **`===` em contador de progresso prende save antigo.** "Leu exatamente 12 marcos" nunca dispara pra quem já tem 13. Limiar é `>=` mais uma marca de "já entregue".
- **Print em servidor de dev vivo, com agentes editando a árvore, sai preto de vez em quando** (recarga no meio). Tamanho do PNG < 10 KB denuncia. E matar um script de leva pelo primeiro PID de `pgrep -f` pega o invólucro errado: liste com `ps -eo pid,ppid,args`, mate o script antes do filho.
- **Nunca `git checkout -- arquivo` numa árvore com trabalho de agente sem commit.** Pra desfazer uma edição minha de uma linha, reverti o arquivo inteiro pro HEAD e apaguei junto o conserto do cantil que o agente de regras tinha feito ali. Desfazer é a substituição exata ao contrário; e antes de qualquer comando que restaura arquivo, `git diff -- arquivo` pra ver o que mais está lá.
- **Sistema todo fixado em teste não tem folga pra consertar bug.** Consertar o rasante mexeu 16 de vida no dano medido e três travas de economia caíram em dominó (cada número é fixado por outra). Medida com 4 sementes tinha ±20 de ruído, mais que a folga da trava: primeiro tirar o ruído da medida (32 sementes), depois ver o que sobra de verdade.

## Rodada 12 (sonda do shader)
- **Rodar o shader de verdade sobre entrada sintética acha o que print nenhum mostra.** A lição "traço de 1 amostra some" era meia verdade tirada de print: a sonda mediu que a vertical de 1 amostra some em 2 de 4 fases da grade, a de 2 em 1 de 4 (quando cai metade em cada célula), e a horizontal nunca. Com o número na mão o conserto foi de 15 linhas no MATCH e fechou o contorno da besta. Regra de filtro nova entra com a sonda dela.
- **Teste que compara duas respostas precisa provar que as duas variam.** A sonda do acento conta quantas células saíram "bloco": 0 ou todas significa que a textura nem chegou ao shader, e a comparação passaria por acaso. E rodei o controle negativo (espelho errado de propósito → 242 divergências) antes de confiar no "0 divergências".
- **Três trabalhos pesados ao mesmo tempo perdem os três.** Galeria (SwiftShader), busca de calibração e prints avulsos juntos levaram a carga a 40 em 12 núcleos e a galeria perdeu quadros por timeout. Enquanto uma galeria roda, só trabalho leve; print avulso espera.
- **Quando três críticos reclamam de sintomas diferentes, procure a causa única.** "Mata às 15 h é tinta", "faixas pretas cortando o chão à tarde" e "a sombra lê como rio" eram a mesma coisa: sombra comprida em 1 bit. Uma constante (a altura mínima da luz, 27° → 53°) resolveu as três; eu vinha tratando cada print como um caso do filtro.
- **Ceder uma trava é a última opção, e quem cede tem de procurar o erro no modelo antes.** Cedi o teto da economia de 1,40 pra 1,43 com justificativa escrita; o crítico achou em dez minutos que o motivo era um `Math.round` num valor esperado e um modelo que contava 1 dragão de um lado e 3 do outro. Antes de mexer num limite: o modelo conta a mesma coisa dos dois lados? Arredonda onde não devia?
- **Meta não atingida se escreve como não atingida.** A ablação da espera variável deu 2 em 16, não os 4 pedidos. Está no teste (com o piso medido), no CLAUDE.md e na tabela das críticas, em vez de trocar o número pedido pelo número que deu.

## Rodada 13
- **Corte de meia célula e cunha na borda das massas ao longe: não.** Parecia o conserto óbvio da escada de blocos
  (sonda passando, espelho em TS, 8 formas). No print piorou: a cunha tem uma inclinação só (a diagonal da célula) e
  a beira real tem qualquer uma, então sai dente; e o corte olha amostra por amostra, que é o chiado que o tom por
  área existe pra esconder. Regra: mudança de imagem se julga em print lado a lado ANTES de escrever sonda e teste.
- `pgrep -f nome` casa com a própria linha de comando que o chama: `kill $(pgrep -f script.sh)` matou o meu shell.
  Guardar o PID na hora de lançar (`echo $!`) e matar por ele.

## Rodada 14
- **Teste que mede a junta, e não a tela, trava o número errado.** O olho do lobo tinha "~1,6 célula a qualquer
  distância" no comentário e no teste, mas a junta do olho mora dentro de um grupo que é desenhado ×2 ao longe, e a
  distância entre os olhos crescia junto com o raio: a 30 m o par tinha 9 células e tapava o corpo. Três rodadas de
  "lobo a 30 m é só um par de olhos" eram isso. Tamanho na tela se confere multiplicando TODAS as escalas do caminho
  até a raiz (e num print com zoom).
- **Antes de mexer numa regra do filtro que "não funciona", prove numa cena mínima que ela não funciona.** Eu ia
  reescrever o aro da figura ao longe; a sonda nova (caixa escura a 30 m contra um paredão de tinta, pelo filtro
  inteiro) mostrou o aro inteiro. O defeito estava no modelo (o olho), não no shader.
- **Em 1 bit, o que precisa se destacar é o negativo do que está em volta, e isso muda com a luz.** A trilha na
  sombra de dia precisa de pontos (em volta é tinta lisa); de noite precisa de tinta lisa (em volta é pontilhado do
  luar). Uma regra só ("miolo pontilhado") resolvia um e apagava o outro.
- Dois agentes mexendo em arquivos vizinhos: quem muda a forma de uma peça (marca de batedor: tripé → trave) avisa
  dos textos que a descrevem em arquivo alheio; conferir com `grep` da palavra antiga antes do commit.

## Rodada 15
- **Antes de desenhar em cima de uma região da tela, confirme o que ela é.** Escrevi uma gravura de sol baixo "no
  céu" e três prints saíram iguais: o que eu chamava de céu acima da vila é a face da serra ao sol (papel liso até
  ~30° de altura; o céu de verdade era só o topo da tela). A classe do pixel se confere pintando-a, não olhando.
- **Marca de depuração no filtro vai no canal de acento.** Pintar tinta (tom) em célula de longe não aparece: o tom
  por área e o passe de maioria apagam mancha solta, que é o trabalho deles. O vermelho é protegido dos dois. Perdi
  dois prints achando que a condição não disparava.
- A descoberta valeu mais que a ideia: serra em papel igual ao céu era um defeito de leitura por si só, e a mesma
  hachura de curvas de nível, em tinta, na face que dá as costas pro sol de verdade resolve "a tarde tem cara de
  manhã" sem mexer na luz presa em 53°.
- **Pintura de depuração em área cheia some: o bloco de acento precisa ser compacto.** Pintei regiões inteiras de
  vermelho pra descobrir a classe de uma mancha e "nada pintava": a regra do bloco compacto apaga área grande, que é o
  trabalho dela. Depuração no canal de acento vai em XADREZ ou LISTRA por célula, nunca chapada. Custou quatro prints.
- **Uma mancha "do filtro" pode ser um objeto do mundo.** A "fita preta no céu" que dois críticos apontaram por duas
  rodadas era a pluma de fumaça de uma cabana, vista por cima da orla. Três hipóteses de filtro (serra em sombra,
  borda do mapa de sombra, água) antes de medir a classe e a distância com padrões. A regra dos "dois palpites e
  depois medir" já estava escrita; vale também quando o palpite parece confirmado por uma medida mal lida.
- **Mudar a régua não é atingir a meta, mesmo quando a régua estava errada.** A meta de pontos cegos só fechou quando
  `seen` deixou de contar mata onde não há árvore (lago, largo, estrada) e as pedras do cume viraram sinal. As duas
  mudanças são defensáveis, mas vão escritas ao lado do número, com o número da régua antiga, e quem julga é o crítico.
- **Teto de teste que depende de proporção envelhece.** "Menos da metade das peças é recortada" quebrou com 50 miúdos
  novos sem que nada estivesse errado. Trava o que a regra quer dizer (construção não vira recorte), não uma fração.
- **Print de luta não é comparável quadro a quadro.** Vi dois lobos em papel cheio no 07 novo e "consertei" a
  contratroca pra não valer de noite. O controle negativo mostrou que a regra nem dispara de noite (`puppet` é zero): a
  diferença pro 07 antigo era o instante da luta (lobos mais perto), não a regra. Antes de culpar a mudança, rode o
  controle com e sem ela. O conserto foi desfeito; o que o quadro mostra de verdade (lobo que não está armando golpe,
  de perto e de noite, sai em papel) é comportamento da rodada 14 e fica anotado pros críticos.

## Rodada 16
- **Sonda que passa de primeira precisa de controle e de dizer o que estava no quadro.** A da costura do ar ao
  longe deu 0,0% de inversão porque a costura não estava na tela (câmera rasante: o raio anda 4,4 vezes a distância
  perpendicular). A da figura contava como tinta o vazio atrás do plano. Toda sonda nova imprime a fração de papel
  da janela (exige 10 a 90%) e roda o mesmo quadro sem a coisa medida.
- **Passe por área apaga célula solta: marca pequena precisa de `keepTone`.** O grão do entardecer sumia inteiro no
  MERGE até a amostra ir marcada como piso (`floored`). Vale pra qualquer marca de uma célula no chão.
- **Marca presa ao chão: lugar no mundo, tamanho na tela.** Chão visto rasante é anisotrópico (uma célula de grade do
  mundo a 8 m dá ~3,6 células de largura por 0,45 de altura). Célula de mundo inteira virou pedra preta; fração fixa
  da célula ficou invisível. O ponto fica no centro da célula do mundo e mede-se em amostras (`dFdx`/`dFdy`).
- **Malha nova no boneco passa pelo mesmo funil das outras.** O losango de aviso feito à mão quebrou três testes
  (sem atributo de cor, altura acima da declarada, orçamento de triângulos do morto). Tudo que entra no modelo sai
  do `Soup`, com `held`, e conta no orçamento.
- **"Vermelho sem dono" pode ter dono: é uma peça vista de longe demais.** Antes de cortar no filtro, achar o dono
  pela geometria (`quem.ts`: o que há ao longo da coluna da tela). Eram fogueira a 66 m, lanterna a 53 m e mastros de
  achado a 69–193 m. O corte certo é por distância no MATERIAL (a brasa não entra na profundidade do filtro) e só de
  dia: de noite a luz ao longe é o chamariz.
- **Sombra comprida em 1 bit lê como vala.** A ideia de "tarde = sombra longa" já estava descartada no comentário do
  `LIGHT_MIN_Y`; ler o comentário da constante antes de mexer nela poupou a leva.
- Comentário de GLSL não leva crase: o shader mora numa template string e a crase fecha a string.
- **Peça repetida pesa em toda cena.** 31 miúdos novos e três peças redesenhadas estouraram o teto de triângulos da
  cena do dragão, que nem os mostra de perto: as malhas dos miúdos são uma só pro vale inteiro e o contador soma os
  dois passes. Antes de multiplicar uma peça, contar triângulos por peça × quantas existem (colmeia e ossada tinham
  ~410 cada, × 29). O conserto foi tirar o que nunca se vê (tampas, lados a mais), não subir o teto.
- **Trabalhador que muda peça de lugar muda a régua de outro.** As canoas foram pra borda da mata (certo pra imagem)
  e abriram dois pontos cegos na densidade, que era de outro trabalhador e já tinha sido medida. Quem junta roda a
  suíte inteira DEPOIS do último trabalhador, não confia na medida que cada um fez no meio.

## Rodada 17
- **O dono de um vermelho se MEDE no pixel, não se deduz da coluna.** Na rodada 16 eu disse que cada célula vermelha
  solta era fogueira, lanterna ou mastro "visto de longe" olhando o que havia ao longo da coluna da tela. Três das
  cinco eram olhos de lobo a 48–171 m (o olho tem tamanho mínimo de uma célula a qualquer distância) e uma era uma
  lanterna a 71 m no canto da tela, onde o corte usava profundidade em vez de distância. A medida certa projeta os
  vértices de cada malha de brilho na tela e diz qual cai no pixel e a que distância.
- **Lista de pixels do crítico se confere na galeria nova antes de dizer que fechou.** Eu marquei "vermelho com dono"
  como fechado sem reabrir os cinco recortes que a crítica deu; a crítica reabriu e os cinco estavam lá.
- **Fila de prints é da máquina, não do agente.** Oito Chromium por software mais vinte processos de simulação
  levaram a carga a 64 em 12 núcleos e TODO print estourou o tempo (também na cópia congelada: não era o shader).
  Regra: print só com `flock` numa trava comum, simulação com no máximo 3 processos, e isso escrito nas regras de quem
  trabalha em paralelo antes de soltar o primeiro.
- **Antes de teorizar sobre um defeito de imagem, despeje o PREP naquele retângulo, com o tom em dígitos.** O
  "trapézio pontilhado" do print 84 não era trilha: era a face de cima de um tronco deitado, com tom 0,93 em xadrez
  de Bayer. Mexi no miolo da trilha na sombra por hipótese, o print não mudou, e a mudança teve de ser desfeita. O
  despejo com limiar (papel / tinta / meio) escondia o defeito: 0,93 contava como papel.
- **Curva de nível vista de cima é régua.** Do cume, toda curva de nível de uma encosta que desce é uma horizontal
  na tela: passo do mundo não resolve. Encosta bem abaixo do olho não leva curva.
- **Dois Vite na mesma pasta de cache se corrompem** ("Multiple instances of Three.js"): cada servidor extra com
  `cacheDir` próprio.
- **Hook de pre-push tem prazo: o da conexão.** O `git push` abre o SSH ANTES de rodar o hook; se o hook passa de
  alguns minutos o GitHub fecha a conexão ociosa e o push cai depois de tudo verde. Medida informativa e lenta (a
  tabela de custo por passe) não mora no hook: `orcamento.mjs --sem-passes` ali, a tabela completa à mão. E o push
  vai com `ServerAliveInterval` (o hook sozinho ainda leva ~9 min com a máquina ocupada).
