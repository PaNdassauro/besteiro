# Críticas das personas

Cada rodada: as cinco personas de `tasks/personas.md` (um subagente cada, sem ver as outras) olham os prints e o
código. Aqui fica o resumo de cada crítica e o que foi feito com cada ponto. Estado: **feito**, **em curso**,
**adiado** (com o porquê) ou **recusado** (com o porquê).

## Rodada 1 — entrega E1 (filtro de imagem + mundo andável)

Notas: Ragnar 5 · Lúcia 5 · Dário 5 · Kenji 5 · Marina 5. Cinco em cinco: a base existe, a imagem não convence.

### Lúcia (direção de arte)
| Ponto | O que foi feito |
|---|---|
| O chão perto é a coisa mais clara da tela, um tapete de `=*%#` | **feito**: a rampa de preenchimento perdeu os glifos cheios (`*%#@`); sobrou ` .':-=+`. Cinza agora é tinta com pontos de papel ou papel com pontos de tinta |
| O meio do quadro vira sopa de `{}()<>[]` | **feito**: quina só até 14 m (era 38); além de 16 m o contorno só usa traço simples (`.,'-_\|/\`) |
| A névoa escurece em vez de afastar | **feito**: névoa de 25 a 300 m na cor do horizonte, que de dia é papel: o longe clareia. O pontilhado some entre 25 e 110 m |
| A besta some ou vira borrão | **feito**: silhueta chapada (madeira em tinta lisa, ferro em papel liso), sem luz da cena, sem acento, escala 0,7 |
| Céu salpicado; dia e noite iguais | **feito**: polaridade por célula. Célula clara é papel com marca de tinta (vídeo inverso); de dia o céu é papel, de noite é tinta. Abaixo de 0,1 é preto liso, acima de 0,9 é branco liso |
| HUD fora da paleta e da grade; "vitral" é confete | **feito**: paleta vitral cortada; HUD nas cores da paleta, barra em `=` (ver rodada 2) |

### Ragnar (mundo aberto)
| Ponto | O que foi feito |
|---|---|
| Não há marco visível de longe | **feito**: o que recorta contra o céu ganha contorno a qualquer distância (a linha das serras e do pico aparece da Estrada do Sul); farol alto na Torre do Vigia |
| Lugares não se leem nos prints | **feito**: prints da rodada 2 tirados de dentro do lugar; o print do lago era um defeito (a fita do rio passava 1 m acima do lago e tapava o céu), corrigido |
| Fora da estrada não há nada | **feito**: ~20 achados à mão longe das estradas (covas, cabana de eremita, carroça tombada, mirantes), cada um com um baú; contam no diário |
| O mesmo kit em todo lugar | **feito**: uma peça própria por lugar (escória e trilho na mina, peles no acampamento, botes no lago, forca na encruzilhada, pedra rúnica nas Pedras de Pé, estandartes e estátua no forte, farol na torre) |
| A vila parece desenhada a compasso | **feito**: raio e ângulo das casas variam, algumas viram pra rua |
| Missões de entrega | **em curso** (rodada 2): emboscada na estrada da carta; Pedras de Pé com segredo noturno |

### Dário (sistemas e combate)
| Ponto | O que foi feito |
|---|---|
| Sem munição não há saída | **feito**: virote que acerta volta ao saquear o corpo; Bram dá 10 virotes quando a aljava e a bolsa estão vazias |
| Carregar o jogo repovoa o vale | **feito**: o save guarda quem morreu |
| Morrer quase não custa; Guardião cai no cansaço | **feito**: ao morrer, quem está vivo recupera a vida; o ouro perdido fica num saco no lugar da morte |
| O segundo dragão nunca aparece | **feito**: depois do primeiro, um braseiro no cume chama o próximo da linhagem |
| A esquiva perfeita não pede tempo | **feito**: perfeita só nos primeiros 0,12 s da esquiva |
| Vantagens de arena num mundo de munição finita; XP para no nível 6 | **feito**: "tiro em leque" gasta um virote só; curva de XP mais curta; lobos e bandidos de estrada renascem depois de dias |

### Kenji (engenharia gráfica)
| Ponto | O que foi feito |
|---|---|
| Props sem recorte por frustum; terreno inteiro projeta sombra | **feito**: um InstancedMesh por pedaço de 128 m × tipo × variante, com esfera de recorte; terreno em 8×8 ladrilhos e fora da sombra |
| O contorno não balança com o vento (material de substituição) | **feito**: o passe de normais usa `userData.geoMaterial`, com o mesmo vento |
| Sombra forçada todo quadro, câmera de sombra tremendo | **em parte**: câmera de sombra alinhada ao texel, sem ligar/desligar `castShadow`. O mapa de sombra ainda é refeito todo quadro (o mato balança); fica pra rodada de desempenho |
| Reescrita de 25 mil matrizes a cada 8 m | **feito**: pedaços montados uma vez; só `visible` muda |
| Atlas 48×80 lido a 7×11 sem mipmap | **feito** por outro caminho: o atlas ganhou mipmaps e o passe final lê no nível certo (`textureLod`); não foi regerado no tamanho da célula |
| Alocação por quadro (Color, Vector3, Set) | **feito** |
| Passe de normais separado (fundir em um) | **recusado**: o mato miúdo e o céu ficam fora do contorno de propósito, e isso depende do passe separado |
| Geração do mundo num worker; `?debug` com tempos | **adiado** pra E4 |

### Marina (joga pouco)
| Ponto | O que foi feito |
|---|---|
| Não entendi a mina; o chão cansa | **feito** junto com Lúcia (rampa leve, contorno simples ao longe) |
| Não sei que aquilo é uma arma; "besta" parece bicho | **feito**: silhueta chapada; a abertura diz "uma besta (arco de gatilho)" |
| `?` e `o` da bússola sem explicação | **feito**: legenda na abertura e na pausa |
| Tela de abertura com jargão e sem objetivo | **feito**: teclas em língua de gente e a primeira frase de objetivo |
| O lago não parece água | **feito**: era o defeito da fita do rio; a água agora tem risco próprio |
