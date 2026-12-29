# Finder na web: listas longas ([#4440](https://github.com/YgorPerez/filmes/issues/4440))

**A lista rola sem buraco, sem pulo e sem trocar título, nos dois perfis. O que atrasa é abrir um título e voltar dele.** No computador, a primeira abertura leva perto de 450 ms na mediana e o Voltar, perto de 220. No celular emulado, levam 811 e 945 ms, e a rolagem longa tem quadros atrasados e cartões sem pôster. No teclado, o título com o foco o perde quando vai para longe da tela.

Este documento só mede. Nada do site mudou. Os consertos ficam em [#4914](https://github.com/YgorPerez/filmes/issues/4914).

## O que foi medido

A mesma Conta e os mesmos perfis do [#4426](2026-12-27-web-first-command.md): Ryzen 7 250, 16 threads, 28 GB, Chrome 159.0.8154.112 headless pelo Playwright 1.64, Node 24.21, saída virtual sem tela física. O build é o de produção de `80da217ad`, com as mudanças do [#4431](https://github.com/YgorPerez/filmes/issues/4431) e com gzip como no Nginx. O contexto do Chrome é novo a cada abertura, sem cache e sem service worker.

| Perfil                                      | Janela           | Rede e CPU                               | Entrada         |
| ------------------------------------------- | ---------------- | ---------------------------------------- | --------------- |
| Computador                                  | 1280 × 720, 1x   | 40 ms, 10 Mbps, CPU sem redução          | mouse e teclado |
| Celular **emulado** (Pixel 7 do Playwright) | 412 × 839, 2,625 | 150 ms, 1,6 Mbps, CPU 4 vezes mais lenta | toque           |

O celular emulado não prova o que um aparelho físico faz. O teclado físico não se aplica a ele, e o toque não se aplica ao computador.

A lista é a de Explorar, com a fixture alongada para 391 títulos e um pôster próprio para cada um, servido na máquina. Notas, Para ver, pessoas, feed e as outras listas usam a mesma grade (`VirtualGrid`), mas não foram medidas.

Cada abertura começa com a página pronta e faz o mesmo caminho:

1. Três comandos para baixo e três para cima, com a lista parada: um giro da roda, um arrasto do dedo ou Page Down e Page Up.
2. Várias telas para baixo e, sem parar, de volta para cima.
3. Até o fim da lista e de volta ao começo.
4. Só no teclado, no meio da lista: Tab de título em título, Tab segurado por 40 títulos em cada sentido, e o título com o foco levado para longe da tela e trazido de volta.
5. No meio da lista: abre um título, fecha, abre de novo, vai à página dele e usa o Voltar do navegador.

**Início do tempo:** `wheel`, primeiro `touchmove`, `keydown` ou `pointerdown`. No Voltar, a hora em que a página o pede. Mouse e toque ficam 50 ms abaixados ao apertar, e esses 50 ms estão nos números.

**Resposta certa:**

- rolar: a lista andou no sentido pedido;
- Tab: o foco visível está no título seguinte;
- abrir: a ficha está à vista com o nome do título;
- fechar: a ficha saiu e a lista está no mesmo lugar;
- página: o nome do título é o da página;
- Voltar: a lista está no mesmo lugar, com o mesmo título à vista.

Foram 20 aberturas por entrada, em rodadas de quatro. Nenhum tempo medido saiu da conta. Uma rodada do computador estourou o prazo antes da primeira abertura terminar, com a máquina a 100% de CPU. Ela não gravou nada e foi refeita no fim.

## Resposta ao comando

Tempos em ms.

| Perfil e entrada    | Comando                              | Até 100    | p50 / p95 / pior      | Maior tempo sem quadro | Meta     |
| ------------------- | ------------------------------------ | ---------- | --------------------- | ---------------------: | -------- |
| Computador, mouse   | rolar para baixo, o primeiro comando | 20 de 20   | 45 / 46 / 46          |                     20 | cumprida |
| Computador, mouse   | rolar para baixo                     | 60 de 60   | 42 / 46 / 50          |                     25 | cumprida |
| Computador, mouse   | rolar para cima                      | 60 de 60   | 41 / 44 / 50          |                     24 | cumprida |
| Computador, mouse   | inverter em movimento                | 20 de 20   | 38 / 42 / 49          |                     29 | cumprida |
| Computador, mouse   | abrir, primeira vez                  | 0 de 20    | 461 / 547 / 560       |                     81 | aberta   |
| Computador, mouse   | abrir de novo                        | 11 de 20   | 98 / 146 / 155        |                     51 | parcial  |
| Computador, mouse   | fechar                               | 20 de 20   | 81 / 90 / 90          |                     41 | cumprida |
| Computador, mouse   | ir à página                          | 15 de 20   | 83 / 125 / 144        |                     76 | parcial  |
| Computador, mouse   | Voltar                               | 0 de 20    | 209 / 404 / 492       |                    361 | aberta   |
| Computador, teclado | Page Down, o primeiro comando        | 20 de 20   | 44 / 50 / 51          |                     22 | cumprida |
| Computador, teclado | Page Down                            | 60 de 60   | 44 / 52 / 54          |                     63 | cumprida |
| Computador, teclado | Page Up                              | 60 de 60   | 39 / 48 / 50          |                     42 | cumprida |
| Computador, teclado | inverter em movimento                | 9 de 20    | 102 / 117 / 119       |                     38 | parcial  |
| Computador, teclado | Tab ao título seguinte               | 120 de 120 | 24 / 32 / 35          |                     33 | cumprida |
| Computador, teclado | abrir, primeira vez                  | 0 de 20    | 419 / 493 / 507       |                     80 | aberta   |
| Computador, teclado | abrir de novo                        | 20 de 20   | 50 / 74 / 75          |                     36 | cumprida |
| Computador, teclado | fechar                               | 17 de 20   | 29 / 3 fora do lugar  |                     44 | parcial  |
| Computador, teclado | ir à página                          | 20 de 20   | 35 / 59 / 68          |                     23 | cumprida |
| Computador, teclado | Voltar                               | 0 de 20    | 236 / 3 fora do lugar |                    166 | aberta   |
| Celular, toque      | arrastar, o primeiro comando         | 18 de 20   | 79 / 100 / 260        |                    248 | parcial  |
| Celular, toque      | arrastar, lista desce                | 54 de 60   | 79 / 113 / 260        |                    401 | parcial  |
| Celular, toque      | arrastar, lista sobe                 | 53 de 60   | 70 / 126 / 236        |                    181 | parcial  |
| Celular, toque      | inverter em movimento                | 18 de 20   | 66 / 162 / 191        |                    279 | parcial  |
| Celular, toque      | abrir, primeira vez                  | 0 de 20    | 811 / 1.090 / 1.211   |                    345 | aberta   |
| Celular, toque      | abrir de novo                        | 0 de 20    | 185 / 324 / 402       |                    185 | aberta   |
| Celular, toque      | fechar                               | 0 de 20    | 135 / 182 / 210       |                    117 | aberta   |
| Celular, toque      | ir à página                          | 0 de 20    | 225 / 341 / 348       |                    257 | aberta   |
| Celular, toque      | Voltar                               | 0 de 20    | 945 / 2.345 / 2.658   |                  1.948 | aberta   |

As linhas de rolar incluem o primeiro comando de cada abertura.

**Três falhas no teclado.** Em 3 de 20 aberturas, a lista estava 294 px adiante do lugar anotado, com o título ainda à vista. Ela já estava assim ao fechar a ficha, antes do Voltar, então o desvio não vem dele. As três contam como falha nas duas linhas, e por isso elas não têm p95. A causa não foi vista.

## A lista em movimento

Vinte percursos por linha. "Sem pôster" é a parte dos quadros com algum cartão à vista sem a imagem.

| Perfil e entrada    | Trecho              | Maior tempo sem quadro, p50 / p95 / pior | Pausas acima de 50 ms | Sem pôster | Mais cartões sem pôster |
| ------------------- | ------------------- | ---------------------------------------- | --------------------: | ---------: | ----------------------: |
| Computador, mouse   | várias telas        | 34 / 46 / 52                             |                     1 |         6% |                       3 |
| Computador, mouse   | várias telas, volta | 23 / 28 / 29                             |                     0 |          0 |                       0 |
| Computador, mouse   | até o fim           | 41 / 64 / 70                             |                     8 |         2% |                       4 |
| Computador, mouse   | até o começo        | 32 / 68 / 73                             |                     3 |          0 |                       0 |
| Computador, teclado | várias telas        | 34 / 37 / 39                             |                     0 |          0 |                       0 |
| Computador, teclado | várias telas, volta | 33 / 37 / 38                             |                     0 |          0 |                       0 |
| Computador, teclado | até o fim (End)     | 39 / 59 / 63                             |                     6 |        91% |                      15 |
| Computador, teclado | até o começo (Home) | 17 / 17 / 17                             |                     0 |        60% |                      15 |
| Celular, toque      | várias telas        | 63 / 159 / 165                           |                    67 |        18% |                      15 |
| Celular, toque      | várias telas, volta | 54 / 114 / 279                           |                    43 |        19% |                      14 |
| Celular, toque      | até o fim           | 102 / 331 / 332                          |                   632 |        89% |                      15 |
| Celular, toque      | até o começo        | 135 / 228 / 436                          |                   791 |        96% |                      15 |

- **Buracos, pulos e títulos trocados:** nenhum, em todos os quadros dos 240 trechos.
- **Depois de parar:** o computador com mouse não teve pausa. O teclado teve 9, todas depois do Home, com a maior de 110 ms. O celular teve 21, com a maior de 134 ms.
- **Espera pela página seguinte:** ao correr até o fim, a lista alcançou o fim do que já tinha sido lido em todos os percursos do celular (até 1.481 ms à espera) e do teclado (até 538 ms). Com o mouse, em nenhum.
- **Foco:** com o Tab segurado, o título certo ficou com o foco nas 40 vezes. Fechar a ficha devolveu o foco ao título nas 20. **Levado para longe da tela e trazido de volta, o título perdeu o foco nas 20.** O Tab seguinte foi parar 25 títulos antes dele, na mediana.

## Memória

Três aberturas por entrada, com quatro idas e voltas pela lista inteira. Medianas depois da coleta de lixo: heap em MB / nós do DOM.

| Entrada             | Pronta    | 1 volta      | 2 voltas     | 3 voltas     | 4 voltas     |
| ------------------- | --------- | ------------ | ------------ | ------------ | ------------ |
| Computador, mouse   | 7,4 / 830 | 11,8 / 889   | 12,0 / 889   | 12,1 / 889   | 12,1 / 889   |
| Computador, teclado | 7,5 / 830 | 9,6 / 2.033  | 10,3 / 7.283 | 10,5 / 8.427 | 10,6 / 8.915 |
| Celular, toque      | 6,1 / 831 | 12,4 / 3.796 | 12,7 / 4.300 | 13,0 / 5.490 | 12,9 / 4.444 |

A primeira volta lê a lista toda, e o heap cresce com ela. Depois, quase para. No teclado, os nós continuam subindo em duas das três aberturas; na outra, caíram de 7.991–8.459 para 3.809 na última volta. Três aberturas não bastam para dizer se há vazamento.

## Trabalho dos quadros

Aberturas à parte, com o trace do Chrome: 3 com o mouse, 4 com o teclado e 6 no celular. O custo de um quadro é todo o tempo da thread principal desde o anterior, scripts e medidor inclusos. **É uma medida parcial:** composição, rasterização e GPU ficam de fora, o Chrome desenha por software e a cadência vem de uma saída virtual. Nenhuma das duas metas fica provada por ela, nem onde o número está dentro. Gravar o trace também encarece o quadro, sobretudo no celular (#4426).

| Perfil e entrada    | Trecho              | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) | Meta    |
| ------------------- | ------------------- | ------: | ----------------: | -------------------: | ------- |
| Computador, mouse   | várias telas        |     375 |              5,40 |       39 (4 quadros) | parcial |
| Computador, mouse   | várias telas, volta |     172 |              4,01 |       29 (2 quadros) | parcial |
| Computador, mouse   | até o fim           |   2.124 |              6,58 |      50 (22 quadros) | aberta  |
| Computador, mouse   | até o começo        |   2.458 |              6,17 |      36 (25 quadros) | aberta  |
| Computador, teclado | várias telas        |     844 |              3,64 |       29 (9 quadros) | parcial |
| Computador, teclado | várias telas, volta |     508 |              3,15 |       34 (6 quadros) | parcial |
| Computador, teclado | até o fim           |   1.226 |             12,65 |      61 (13 quadros) | aberta  |
| Computador, teclado | até o começo        |     161 |              9,98 |       64 (2 quadros) | aberta  |
| Celular, toque      | várias telas        |   1.253 |             13,07 |     147 (13 quadros) | aberta  |
| Celular, toque      | várias telas, volta |     733 |             15,22 |      175 (8 quadros) | aberta  |
| Celular, toque      | até o fim           |   8.050 |             22,00 |     216 (81 quadros) | aberta  |
| Celular, toque      | até o começo        |   8.405 |             19,66 |     145 (85 quadros) | aberta  |

**O trace travou várias vezes no computador.** As duas rodadas de três aberturas estouraram o prazo depois de gravar uma por entrada, e 5 de 8 tentativas de uma abertura só também estouraram. Nas cinco, a página ficou na tela em que o percurso acaba, o que aponta para o Chrome ao entregar o trace, e não para o site. Essas aberturas não gravaram nada, e as médias do computador vêm de poucas.

## Relógio, carga e incerteza

A página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms), e não diz quando a tela física mudaria. As leituras são da thread principal: a rolagem que o Chrome compõe fora dela pode ter andado antes. O medidor custou 0,20 ms por quadro no computador e 0,93 no celular (medianas).

**Uma primeira série foi descartada inteira.** Nela, o medidor relia todos os quadros do percurso a cada passo e criava pausas nos trechos até o fim e até o começo. Com o mouse, a mediana era de 12 e 16 pausas por percurso; com o medidor corrigido, é zero. Todos os números daqui são da série refeita.

Outros agentes usavam a máquina ao mesmo tempo. Cada rodada esperou até quatro minutos pela CPU abaixo de 25% de uso e seguiu mesmo sem isso. Nos comandos medidos, a carga foi de 2,1 a 54,7, com mediana de 7,9, em 16 threads.

| Rodada     | Perfil     | CPU antes / depois | Carga antes / depois |
| ---------- | ---------- | ------------------ | -------------------- |
| 1, perdida | computador | 100% / 100%        | 79,8 / 64,9          |
| 1          | celular    | 100% / 12%         | 61,5 / 5,0           |
| 2          | celular    | 10% / 70%          | 4,7 / 16,6           |
| 2          | computador | 16% / 48%          | 17,8 / 17,3          |
| 3          | computador | 15% / 50%          | 8,2 / 12,1           |
| 3          | celular    | 15% / 15%          | 8,4 / 2,7            |
| 4          | celular    | 19% / 18%          | 2,8 / 11,5           |
| 4          | computador | 20% / 52%          | 10,7 / 12,4          |
| 5          | computador | 23% / 100%         | 7,7 / 41,8           |
| 5          | celular    | 24% / 80%          | 24,9 / 19,0          |
| 1, refeita | computador | 21% / 38%          | 5,6 / 5,4            |

As rodadas do trace tiveram mais carga: a primeira do celular começou e acabou com a CPU a 100%, e a segunda, com 53% e 35%.

A carga pesa mais onde o número está perto de 100 ms. Abrir de novo e ir à página com o mouse, inverter no teclado e arrastar no celular não se decidem sem uma máquina livre. No celular, o Voltar foi de 705 a 1.039 ms de mediana em quatro rodadas e de 1.770 na outra, que começou com a máquina quase livre. As linhas abertas passam da meta em todas as rodadas.

## Pistas, sem teste

- **Foco perdido:** a grade tira da página a linha que fica a mais de três da tela (`OVERSCAN` em `frontend/src/ui/ds/virtual-grid.tsx`), mesmo que ela tenha o foco.
- **Espera no fim:** a página seguinte só é pedida com uma das duas últimas linhas à vista (`END_ROWS`).
- **Cartões sem pôster:** a imagem só é pedida quando a linha dela entra na página.
- **Primeira abertura:** a ficha e o diálogo chegam por `lazy` e `onDemand` (`GalleryFilmSheet` em `gallery.tsx`, `frontend/src/ui/ds/sheet.tsx`), como no [#4698](https://github.com/YgorPerez/filmes/issues/4698).
- **Voltar no celular:** até 1.948 ms sem quadro. A causa não foi vista.

## O que falta

- Todas as linhas abertas e parciais acima, em [#4914](https://github.com/YgorPerez/filmes/issues/4914). A comparação com o que outros publicaram e o teste de candidatos também foram para lá.
- Aparelho físico, GPU e cadência exibida. Nada aqui os mede.
- As outras listas da mesma grade.

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=long-lists.e2e.ts E2E_LISTS_OUT=/tmp/long-lists.jsonl
E2E_LISTS_LAUNCHES=4 pnpm exec playwright test --workers=1 -g "the time of"
node scripts/list-report.ts /tmp/long-lists.jsonl
```

- `E2E_LISTS_TRACE=1` grava o trace, para o trabalho dos quadros. No computador, use uma abertura por vez (`E2E_LISTS_LAUNCHES=1` com `E2E_LISTS_BY=pointer` ou `keyboard`) e repita as que travarem.
- `E2E_LISTS_TRIPS=4` faz quatro idas e voltas, para a memória.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_LISTS_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.

## Retomada em 28 de dezembro (#4914)

### Foco e posição

- A grade desmontava a linha com foco nos 20 percursos do teclado. Agora conserva essa linha e as duas vizinhas. A história de 600 itens vai aos dois extremos, verifica o foco, a altura, a posição e o próximo Tab, com menos de 100 botões montados. Passou nos dois tamanhos de tela. A repetição dos 20 percursos segue pendente.
- Os 294 px vieram da medição. Ao receber foco, o cartão parcialmente visível faz o navegador rolar. O medidor aceitava os 12 quadros anteriores como prova de repouso. Agora descarta esse histórico antes de focar e de rolar durante o preparo.
- Havia outro deslocamento real. Ao remontar a grade, a primeira conta ignorava os espaços entre linhas. A história a 5.000 px do topo ficou 440 px fora do lugar antes da correção e acertou a posição na primeira montagem depois. Fechar e voltar pelo histórico passaram no Explorar nos dois tamanhos de tela.

O [extrator de linhas do TanStack Virtual](https://tanstack.com/virtual/latest/docs/api/virtualizer#rangeextractor) permite manter só as linhas necessárias longe da tela. Aumentar a margem de desenho para o mesmo fim montaria todos os cartões até o foco. O custo da escolha é tratar dois trechos na grade, na troca de tamanho de pôster e no medidor. A [medição antes da pintura do React](https://react.dev/reference/react/useLayoutEffect) põe a leitura inicial da posição no caminho da primeira pintura. As medições seguintes continuam fora do retorno do observador.

### O que a antecipação cobre

A busca do #4698 carregava os arquivos leves da ficha ao focar o campo. Uma lista sem busca não recebia essa antecipação. O candidato pede esses arquivos na primeira rolagem e conserva a leitura dos dados do título para a intenção sobre o cartão. A grade passa a pedir a página seguinte com cerca de uma tela restante depois de rolar. A história de dez linhas confirma o pedido após rolar 30% de uma tela e nenhum pedido inicial. O teste de limites de rede passou. Quem para de rolar logo depois pode baixar arquivos que não usará.

Para medir só a ficha, a página e a volta, acrescente `E2E_LISTS_TITLES=1` ao comando acima. A abertura agora conta quando o nome aparece, inclusive no esqueleto da ficha. Os tempos antigos que exigiam o conteúdo inteiro não servem de base para essa comparação.

### Duas comparações alternadas

Em 28/12, cinco aberturas por entrada em cada rodada, base, candidato, base, candidato. Builds locais de f298bc5d9 e do candidato do #4914 antes de incorporar a base do spec. Chrome no mesmo PC compartilhado, celular simulado. Cada par de colunas dá a mediana em ms da primeira resposta em cada rodada. A última coluna conta as respostas do candidato em até 100 ms nas dez aberturas.

| Entrada e comando | Base 1 | Candidato 1 | Base 2 | Candidato 2 | Até 100 |
| ----------------- | -----: | ----------: | -----: | ----------: | ------: |
| Mouse, abrir      |    129 |         130 |    104 |         121 |    1/10 |
| Mouse, reabrir    |    120 |         119 |     94 |         108 |    2/10 |
| Mouse, fechar     |    100 |          91 |     77 |          88 |    8/10 |
| Mouse, página     |    253 |         243 |    217 |         236 |    0/10 |
| Mouse, voltar     |    120 |         109 |     50 |          66 |    5/10 |
| Teclado, abrir    |    363 |          59 |    334 |          40 |   10/10 |
| Teclado, reabrir  |     51 |          52 |     26 |          32 |   10/10 |
| Teclado, fechar   |     32 |          30 |     16 |          22 |   10/10 |
| Teclado, página   |    211 |         414 |    166 |         383 |    0/10 |
| Teclado, voltar   |    116 |         109 |     53 |          63 |    5/10 |
| Toque, abrir      |   2676 |        1370 |   2198 |         390 |    0/10 |
| Toque, reabrir    |    483 |         381 |    227 |         315 |    0/10 |
| Toque, fechar     |    302 |         310 |    148 |         231 |    0/10 |
| Toque, página     |    998 |         976 |    624 |         802 |    0/10 |
| Toque, voltar     |    666 |         729 |    325 |         728 |    0/10 |

Nas 60 voltas, inclusive nas da base, a rolagem coincidiu e o cartão estava visível. O medidor ainda não comparava o topo do cartão. A primeira abertura melhorou nos dois pares com teclado e toque. O mouse já podia antecipar a leitura ao passar sobre o cartão. Só abrir, reabrir e fechar com teclado atingiram a meta nestas amostras. As linhas com parte dos comandos no prazo continuam parciais e as com zero continuam abertas.

**Riscos para repetir em máquina livre.** Abrir a página pelo teclado levou mais tempo nos dois pares. Em 7 de 10 aberturas do candidato e 2 de 10 da base levou mais de 350 ms, sem pausa de quadro acima de 50 ms nessas aberturas. No toque, fechar e voltar também demoraram mais nos dois pares. Na volta houve pausas de até 977 ms no candidato e 1.190 ms na base. A carga mudou entre rodadas e a posição alcançada após quatro rolagens variou entre 1.364 e 3.343 px no celular. A causa dessas diferenças continua em aberto. Não usar esses tempos para aprovar a integração sem conferir as regressões.

Faltam repetir a inversão no teclado, os gestos para baixo (inclusive o primeiro), para cima e de inversão no celular, a espera no fim da página, os pôsteres em branco, as pausas, a memória e os 12 trechos de trabalho por quadro da tabela original. Pedir a página mais cedo tem prova de comportamento, sem ganho de tempo demonstrado. O limite de imagens ficou igual. Não se mediram aqui as demais listas, a GPU ou a cadência em aparelho físico.

### Ficha e paginação separadas (#4914)

Em 28/12, usei um único build de 6d58f3ef3 com duas chaves temporárias no navegador. F conserva o foco e mede a grade antes da pintura. S acrescenta a F só a ficha na primeira rolagem, P só a página antecipada e SP as duas. O código que observa a rolagem continuou no build mesmo com P desligado. A comparação isola os pedidos, sem medir o custo de remover o observador. O medidor, os arquivos servidos e os limites de imagens foram iguais nas quatro variantes.

Chrome sem janela, um worker, fixture com 391 títulos, PC compartilhado. A cada perfil, preparei a lista inteira uma vez e abri um contexto novo por variante. Quatro blocos na ordem F/S/SP/P, P/SP/S/F, S/F/P/SP, SP/P/F/S. No modo de títulos, pedi sucessivamente 600, 1.200, 1.800 e 2.400 px do topo, descartando os quadros anteriores a cada passo. Comparei dentro de cada bloco apenas o mesmo cartão na mesma posição. Quatro aberturas de toque pararam em 1.665 px (P1, S3, P3, SP4) e uma de mouse em 2.399 (F1). Nas 48 voltas, a rolagem coincidiu e o mesmo cartão ficou visível. O medidor não registrava a coordenada vertical do cartão na volta, por isso essas amostras não demonstram que ele voltou à mesma altura. Ao fechar a ficha, o foco voltou ao cartão nas 16 aberturas com teclado.

Medianas em ms, antes → depois. Cada linha usa apenas os pares que coincidiram naquela comparação.

| Entrada | Mudança | Pares |       Abrir |    Fechar |   Reabrir |    Página |    Voltar |
| ------- | ------- | ----: | ----------: | --------: | --------: | --------: | --------: |
| Mouse   | F → S   |     3 |   106 → 114 |   76 → 77 |   89 → 89 | 214 → 213 |   43 → 48 |
| Mouse   | F → P   |     3 |    106 → 90 |   76 → 79 |   89 → 89 | 214 → 214 |   43 → 56 |
| Mouse   | S → SP  |     4 |   113 → 108 |   75 → 75 |   89 → 92 | 213 → 222 |   46 → 58 |
| Teclado | F → S   |     4 |    331 → 29 |   12 → 12 |   26 → 23 | 164 → 159 |   45 → 43 |
| Teclado | F → P   |     4 |   331 → 369 |   12 → 15 |   26 → 26 | 164 → 169 |   45 → 53 |
| Teclado | S → SP  |     4 |     29 → 35 |   12 → 16 |   23 → 28 | 159 → 177 |   43 → 58 |
| Toque   | F → S   |     3 |  1664 → 279 | 150 → 154 | 192 → 215 | 645 → 681 | 245 → 309 |
| Toque   | F → P   |     2 | 1684 → 2392 | 174 → 216 | 221 → 276 | 667 → 804 | 263 → 891 |
| Toque   | S → SP  |     2 |   262 → 309 | 143 → 177 | 195 → 269 | 657 → 766 | 298 → 481 |

**Decisão.** Retirei as duas antecipações. S acelerou a primeira abertura em todos os pares de teclado e toque, mas atrasou o Voltar nos três de toque. P atrasou o Voltar em todos os pares com F. Sobre S, P atrasou a página pelo teclado nos quatro pares. A demora acima de 350 ms apareceu uma vez em F e uma em SP no teclado. Com toque, fechar piorou nos três pares F → SP (150 → 182 ms), mas só em um dos três F → S. A amostra não identifica a causa interna nem prova que o atraso sumiu. Avaliar a ficha por intenção de teclado separadamente continua em aberto.

Respostas de F em até 100 ms nas quatro aberturas de cada entrada, incluindo as sem par. Zero indica meta aberta, parte indica parcial e quatro indica atingida só nesta amostra.

| Entrada | Abrir | Fechar | Reabrir | Página | Voltar |
| ------- | ----: | -----: | ------: | -----: | -----: |
| Mouse   |   1/4 |    4/4 |     4/4 |    0/4 |    4/4 |
| Teclado |   0/4 |    4/4 |     4/4 |    0/4 |    4/4 |
| Toque   |   0/4 |    0/4 |     0/4 |    0/4 |    0/4 |

### Percursos na mesma fixture

Uma abertura por entrada e variante sem trace, exceto o mouse. Na primeira tentativa com mouse, o medidor tentou abrir um cartão que já tinha saído da tela ao saltar para o meio da lista. Passei a descartar os quadros anteriores a esse salto antes de esperar o repouso. Os percursos do computador abaixo usam essa correção. As 48 aberturas curtas não passam por esse salto.

- **Inversão e gestos, parciais.** Com F, a inversão levou 73 ms no teclado e 23 ms no toque. Descer levou 40, 114 e 39 ms, subir 75, 35 e 29 ms. Com P, inversão em 74 e 36 ms, descida em 44, 25 e 23 ms e subida em 47, 60 e 39 ms. Falta repetir em máquina livre, inclusive o primeiro gesto.
- **Paginação, aberta.** Na primeira ida ao fim, o rodapé de espera ficou visível por 418 → 201 ms no teclado e 411 → 134 ms no toque (F → P, soma por percurso). Só uma passagem em ordem fixa. O benefício precisa se repetir sem o custo observado no Voltar.
- **Pôsteres e pausas, abertos.** Com F no toque, havia pôster por carregar em 2.172 de 2.282 quadros até o fim e 2.171 de 2.240 na volta. Foram 72 intervalos acima de 50 ms, máximo de 307 ms. Com P, 1.740 de 1.818 e 1.797 de 1.819, 59 intervalos, máximo de 234 ms. O medidor não apontou linha ausente nem título trocado. Ele cobria todo o intervalo entre a primeira e a última linha desenhadas e podia deixar passar uma lacuna entre grupos de linhas.
- **Foco preservado na amostra, memória aberta.** Com F e P o cartão manteve o foco ao sair de vista e voltar, o Tab seguinte ficou nele e os dois percursos de Tab mantido terminaram no cartão esperado. Com F após cada ida e volta do teclado, a coleta de lixo deixou 2.414, 6.602, 9.006 e 10.340 nós, 1.289, 1.652, 2.002 e 2.168 ouvintes e 9,8, 10,4, 10,8 e 11,0 MB de heap. O crescimento merece investigação com perfis de retenção. Uma série não demonstra vazamento.

Trabalho na thread principal com F em ms, média / média do pior 1% dos commits do navegador em cada trecho, uma abertura com trace por entrada. Metas de 6,06 e 16,67 ms ainda sem comprovação. A medição inclui o próprio medidor e exclui composição, rasterização e GPU.

| Entrada | Várias telas |      Retorno |    Até o fim | Até o começo |
| ------- | -----------: | -----------: | -----------: | -----------: |
| Teclado | 1,75 / 16,75 | 2,30 / 23,53 | 3,82 / 34,06 | 3,17 / 44,63 |
| Toque   | 6,37 / 66,97 | 6,55 / 55,25 | 7,30 / 73,03 | 8,23 / 65,04 |
| Mouse   | 2,33 / 30,99 | 2,38 / 27,18 | 2,46 / 28,89 | 2,37 / 23,08 |

O pior 1% passou de 16,67 ms nos 12 trechos. As médias passaram de 6,06 ms nos quatro de toque. Continuam abertas a repetição em máquina livre, as demais listas, a cadência exibida e a medição em aparelho físico.

### Grade isolada e limites da medição (#4914)

O teste com 391 cartões simplificados comparou a base `64c9d3105` e o candidato `ee214a794` na ordem ABBA, com e sem o medidor de quadros. Após duas coletas de lixo em cada uma das quatro idas e voltas com End e Home, o Chrome contou 581 nós nas duas versões sem foco inicial. Com foco inicial, a base perdeu o foco e ficou em 581 nós. O candidato manteve o foco e ficou em 617. Havia 223 elementos ligados ao documento nos dois casos. A diferença ficou estável. O teste isolado não explica o crescimento no Explorar completo, que continua em investigação.

Nas novas medições, o relatório separa rolagem e visibilidade da conferência do topo do cartão, com tolerância de 1 px. O medidor de lacunas desconta o espaço normal entre linhas e conta a união dos intervalos desenhados. Para a memória, o arquivo registra os nós após a primeira e a segunda coleta e os elementos ligados ao documento. Os números históricos vieram de uma coleta.

Em uma execução do Explorar completo com o novo medidor, no computador com teclado e sem trace, ficaram 738 elementos ligados ao documento ao fim de cada uma das quatro viagens. Antes de focar um cartão, o Chrome contou 3.490, 1.538, 5.414 e 6.678 nós após a primeira coleta e 3.466, 1.538, 5.414 e 6.582 após a segunda. O heap após a segunda ficou em 10,0, 9,8, 10,3 e 10,5 MB. A variação persiste e uma execução não identifica o que reteve os nós. Na volta da página do título, a rolagem permaneceu em 14.548 px e o topo do cartão em 299,8 px.

### Memória do Explorar enquanto os pôsteres chegam (#4914)

Em 28/12, no build de `4a98bab4a`, repeti quatro viagens de End e Home antes de focar um cartão, no Chrome sem janela, computador com teclado, fixture de 391 títulos e um worker. Comparei uma abertura com o medidor de quadros a outra sem ele. Sem o medidor, usei a posição da página e o fim da grade para conferir os extremos, com pausas de 220 ms no lugar da espera por 12 quadros quietos. Houve uma leitura extra após um segundo em cada viagem. As condições de repouso diferem, por isso a comparação só verifica se o fenômeno aparece nos dois casos.

| Medidor   | Nós após duas coletas nas viagens 1 a 4 | Imagens desconectadas no primeiro perfil da viagem 4 | Nós em repouso |
| --------- | --------------------------------------- | ---------------------------------------------------: | -------------: |
| Ligado    | 5.730, 6.802, 5.860, 5.410              |                                                  185 |            878 |
| Desligado | 2.984, 8.188, 10.886, 12.526            |                                                  478 |            878 |

Nos dois perfis de heap da quarta volta, o caminho curto de retenção de todas essas imagens passou por `GC roots → C++ Persistent roots → Pending activities → HeapVectorBacking → img`. Da imagem chegava-se aos ancestrais até o cartão. Havia tantos cartões desconectados quanto imagens. Depois do repouso, os perfis já não tinham nós nativos desconectados. A captura do perfil em si dá tempo para parte dos pedidos terminar.

Em outra rodada, sem capturar perfis, esperei os pedidos de imagem terminarem a cada volta. Nas oito viagens, três leituras consecutivas deram 878 nós, com 738 elementos ligados ao documento. A última leitura de cada viagem deu 408 ouvintes com o medidor e 398 sem ele. Sem o medidor, o heap estabilizado foi de 9,52 MB na primeira viagem a 9,58 MB na quarta. A retenção temporária ocorreu mesmo sem o medidor. O resultado não descarta outros vazamentos, nem mede o pico durante o movimento, a memória da GPU ou o custo em outro aparelho.

#### Repetir a medição de memória

Em `frontend/`, use um arquivo de saída novo e o mesmo perfil do computador. O servidor dos pôsteres da fixture precisa de `openssl` no PATH.

```sh
export E2E_SPECS=long-lists.e2e.ts E2E_LISTS_OUT=/tmp/list-memory.jsonl
E2E_LISTS_LAUNCHES=1 E2E_LISTS_TRIPS=4 E2E_LISTS_BY=keyboard E2E_LISTS_IDLE=1 pnpm exec playwright test --project desktop --workers=1 -g "the time of"
node scripts/list-report.ts /tmp/list-memory.jsonl
```

O modo de memória usa o medidor de quadros. Para reproduzir o controle sem ele ou obter perfis de heap é preciso instrumentar o teste à parte. A espera muda as condições da viagem seguinte, por isso esse modo termina após as viagens, grava somente memória e recusa `E2E_LISTS_TRACE=1` e `E2E_LISTS_TITLES=1`.

- `legacy` identifica leituras antigas, `regular` as do percurso normal, sem espera extra, e `immediate` as imediatas do modo de memória. O JSON registra pedidos de imagem pendentes antes e depois da leitura (`pendingBefore` e `pending`). A tabela usa a contagem posterior. O CDP conta pedidos do tipo Image até a conclusão ou falha, inclusive fora da tela. Isso não mede a decodificação.
- Depois da leitura imediata de cada viagem, o teste consulta a fila a cada 350 ms. Com a fila vazia, faz duas coletas por leitura. Uma nova imagem reinicia a sequência mesmo que termine entre leituras. A terceira leitura consecutiva com o mesmo número de nós após a segunda coleta vira `idle`. O heap e os ouvintes podem variar.
- O prazo é de 45 s por viagem. Uma leitura em curso pode terminar depois do prazo e já não vale como estabilizada. A tabela de `timeout` separa pedidos ainda pendentes de uma sequência que não se completou com a fila vazia. Essas viagens conservam a leitura imediata e ficam fora da mediana em repouso.

Na conferência do novo modo sobre `c802ca5c6`, com uma abertura de teclado em 28/12, as leituras imediatas deram 5.488, 6.718, 878 e 2.562 nós, com 204, 226, 9 e 78 pedidos de imagem pendentes após as coletas. As quatro leituras em repouso deram 878 nós, com 408, 409, 416 e 415 ouvintes. A espera foi de 5,40, 4,74, 1,43 e 2,70 s. A terceira viagem já tinha a contagem final de nós enquanto ainda chegavam imagens. A fila sozinha não diz quantos cartões continuam retidos.
