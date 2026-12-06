# Especificação das entregas E2 e E3 (gente, missões, combate, cripta, dragão)

Documento de trabalho pros subagentes. Leia inteiro antes de escrever código.

## O jogo
`besteiro` é um RPG de mundo aberto em primeira pessoa, todo desenhado em ASCII de duas cores (tinta e papel) com
contorno, na linha de *Return of the Obra Dinn*. O mundo 3D é three.js; um filtro (`src/render/obra.ts`) troca cada
célula da tela por um glifo. Mundo original: as **Terras de Brumafria**, vale nórdico frio. Nada de nomes, lugares,
personagens ou lore de jogos existentes.

Você é um besteiro (atirador de besta) que chega pela Estrada do Sul. Os dragões voltaram ao Pico da Cinza.

## Regras do repositório (valem pra todo arquivo)
- TypeScript estrito, sem `any`. Comentários curtos em português do Brasil, como o resto do código.
- **Simulação pura em `src/lib`** (sem DOM, sem three), com passo fixo de 1/120 s, determinística (sorteio com semente:
  `rand(seed)` de `src/lib/vec.ts` devolve `[valor, próximaSemente]`). **Desenho em `src/render`** (three), só desenha.
- Todo módulo de `src/lib` vem com teste vitest (`*.test.ts`, ambiente node). Teste longo: uma asserção sobre o
  agregado, não uma por passo.
- Verificação obrigatória antes de dizer que terminou: `cd /home/pandassauro/besteiro && npx tsc -p tsconfig.json`
  (0 erros) e `npx vitest run <seu arquivo de teste>` passando.
- **Só crie/edite os arquivos que a sua tarefa lista.** Não edite arquivos existentes; se precisar de algo que não
  está exportado, copie a lógica mínima ou relate no fim. Não rode git. Não instale pacotes.
- Unidades: metros, segundos. y pra cima. **yaw 0 olha pra -z (norte); o yaw cresce virando à esquerda.**
  `lookDir(yaw, pitch)` em `src/lib/player.ts`. O yaw que olha de (x,z) pra (tx,tz): `yawTo` em `src/lib/hud.ts`.
  Um objeto three girado por `rot` em y tem a frente (+z local) apontando pra `(sin rot, cos rot)` no mundo.

## O que já existe (leia o que for usar)
- `src/lib/world/layout.ts`: `PLACES` (id, nome, x, z, r), `place(id)`, `ROADS`, `HALF` (meio lado do vale: 320).
  Lugares: `vau` (Vau do Corvo, a vila, -55,150), `encruzilhada` (10,40), `pedras` (Pedras de Pé, 75,-5),
  `forte` (Forte Quebrado, 175,-110), `torre` (Torre do Vigia, 250,60), `lago` (Lago Espelho, 140,185),
  `mina` (Mina Velha, 80,-222), `pico` (Pico da Cinza, -170,-175; cume aplainado, raio 42),
  `tumulo` (Túmulo de Ossofundo, -215,60), `acampamento` (dos Caçadores, -150,238), `estrada` (começo, 40,290).
- `src/lib/world/field.ts`: `groundAt(x, z)` (altura do chão), `waterLevel(x, z)`.
- `src/lib/world/sites.ts`: `allSites()` (todas as construções: `kind`, `x`, `y`, `z`, `rot`, `w`, `d`, `h`, `place`).
- `src/lib/world/world.ts`: `world()` → `{ sites, props, chunks, colliders }`; `colliders.blocked(x, z, r)`,
  `colliders.resolve(pos, r)`.
- `src/lib/player.ts`: `Player`, `Input`, `Env`, `stepPlayer`, `eyePos`, `bodyCenter`, `lookDir`.
- `src/lib/overworld.ts`: `Overworld` (estado do mundo aberto), `WORLD_ENV`, `stepOverworld`.
- `src/lib/game.ts` + `dragon.ts` + `upgrades.ts` + `tuning.ts`: a luta de arena contra o dragão (o "duelo"), com
  besta, virotes, esquiva perfeita, frasco. `T` em `tuning.ts` tem os números do besteiro.
- `src/render/props.ts`, `src/render/structures.ts`: exemplos do estilo de modelagem (cor por vértice em cinza,
  sombreamento chapado, geometria não indexada com `position`/`normal`/`color`).

## Estilo de modelagem (pra quem desenha)
Duas cores: o que conta é silhueta, formas grandes e contraste de albedo em cinza (madeira escura 0,25; pedra 0,6;
pano claro 0,8; pele 0,75; ferro 0,15; osso 0,9). Facetas chapadas. Detalhe em relevo de geometria, não em textura.
O que brilha (fogo, olhos de morto-vivo, magia) vai em geometria `glow` separada, desenhada sem luz numa cor
saturada (o filtro lê como cor de acento).

## A história (original)
- **Missão principal, "A Linhagem da Cinza"**
  1. Falar com **Odila, a anciã** de Vau do Corvo.
  2. Buscar a **Pedra de Brasa** no fundo do **Túmulo de Ossofundo** (cripta com mortos; um Guardião no fim).
  3. Levar a pedra a Odila: ela a acorda e a besta passa a ferir dragão.
  4. Subir o **Pico da Cinza** e abater o **Dragão Rubro** (o duelo de arena).
  5. Voltar a Odila. Fim da história; o mundo continua (dragões seguintes da linhagem ficam como desafio no cume).
- **Missões paralelas**
  - *Peles pro inverno*: **Torvo, o caçador** (Acampamento) quer 5 peles de lobo. Paga em ouro e aumenta a aljava.
  - *O selo roubado*: **Sága, a taverneira** quer de volta o selo da guilda que os bandidos do Forte Quebrado
    levaram (está com o chefe deles). Paga em ouro e poções.
  - *Ferro velho, besta nova*: **Bram, o ferreiro** melhora a besta (dano) por 3 minérios + ouro; vende virotes.
  - *Carta pra torre*: **Ilse, a pescadora** (Lago) pede pra levar uma carta ao irmão **Hakon, o vigia** (Torre).
  - **Dago, o mineiro** (Mina Velha) vende minério. Aldeões soltam uma fala.
- **Itens**: virote (munição), poção (cura, é o frasco do besteiro), ouro, pele de lobo, minério, selo da guilda,
  carta, pedra de brasa.
- **Inimigos**: lobo (matilhas nas matas), bandido (espada) e arqueiro (arco) no forte e em emboscada de estrada,
  chefe dos bandidos (forte), morto (esqueleto de túmulo, lento e duro) e o Guardião de Ossofundo (cripta).
- **Progressão**: experiência por abate e missão; cada nível dá uma vantagem à escolha (as de `upgrades.ts`).
