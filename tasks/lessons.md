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
