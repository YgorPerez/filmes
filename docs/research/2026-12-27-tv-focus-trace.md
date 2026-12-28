# Finder na TV · Onde vai o tempo de uma seta ([#4409](https://github.com/YgorPerez/filmes/issues/4409))

**Uma seta no Início do Fire Stick leva uns 170 ms até o quadro que a mostra, e uns 100 ms disso são o JavaScript e a montagem das views.** O anel nativo se move no primeiro quadro, em 8 ms. O que demora é o resto: o `onFocus` chega ao JS em 5 a 8 ms, o JS roda uns 70 ms de CPU, o React monta as views aos 100 ms e o quadro com o cartão novo sai aos 170 ms. Entre o anel e esse quadro, a tela passa uns 115 ms sem quadro novo.

A hipótese testada foi a compilação JIT do ART, que disputa a CPU com cada passo no estado em que o app sai da loja (`speed-profile`). Compilar o mesmo APK inteiro antes (`speed`) tirou o JIT do caminho e baixou a mediana das setas simples de 271 ms para 218 ms, e o p95 de 1.136 ms para 846 ms. O custo de quadro (proxy) caiu de 7,4 ms para 5,9 ms na média, abaixo do orçamento de 6,06 ms. A cauda continua em 60 ms, longe dos 16,67 ms. Nenhuma seta chegou a 100 ms nos dois casos.

**Compare com os números sem espelho da seção abaixo, não com os absolutos de 27/12.** A coleta original provavelmente teve um espelho de tela ligado, e o controle foi repetido sem ele no [#4823](https://github.com/YgorPerez/filmes/issues/4823).

## Repetição do controle sem o espelho ([#4823](https://github.com/YgorPerez/filmes/issues/4823))

Um espelho de tela (`scrcpy`) ficou ligado no Stick das 12h25 de 27/12 até perto das 2h de 28/12, e esta coleta não conferiu se ele rodava. O controle foi repetido em 28/12/2026, das 4h57 às 5h27: três traces e seis aberturas com vídeo, sem nenhum `scrcpy.Server` antes nem depois de cada um. App: versionCode 1144, SHA-256 `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`, em `speed-profile`, instalado de novo antes de cada trace. O `speed` não foi repetido: o trabalho de compilação está no [#4703](https://github.com/YgorPerez/filmes/issues/4703).

Etapas do controle, em ms depois da tecla. Cada célula traz a mediana de 27/12 (um trace, 8 setas por ritmo) → a nova (três traces, 24 setas por ritmo).

| Setas                              |  Anel nativo |    Foco ao JS |      Montagem | Quadro da montagem |     Desenhado |   JS na CPU | JS esperando CPU | JS bloqueado |         JIT |     Maior vão |
| ---------------------------------- | -----------: | ------------: | ------------: | -----------------: | ------------: | ----------: | ---------------: | -----------: | ----------: | ------------: |
| Lentas (1.500 ms)                  |   8,1 → 11,0 |    7,5 → 10,0 | 103,7 → 113,2 |        64,7 → 61,2 | 173,2 → 186,6 | 72,6 → 88,3 |       15,4 → 9,5 |    9,2 → 4,9 | 52,4 → 64,4 | 117,2 → 121,3 |
| Rápidas (300 ms)                   |  11,0 → 12,9 |    23,7 → 8,9 |   98,5 → 90,8 |        45,8 → 39,9 | 175,8 → 156,2 | 69,3 → 66,5 |       15,4 → 5,4 |    4,2 → 4,4 | 43,7 → 34,9 |  96,2 → 100,3 |
| Rajada (150 ms)                    |   13,0 → 9,8 |    15,3 → 9,5 |   96,4 → 86,4 |        43,5 → 35,7 |  97,3 → 141,2 | 66,4 → 68,2 |        8,6 → 4,7 |    5,3 → 0,9 | 27,2 → 25,4 |   33,9 → 85,2 |
| Primeira da abertura (1 e 3 setas) | 106,3 → 12,2 | 556,8 → 206,2 | 570,9 → 426,2 |      106,8 → 134,0 | 793,9 → 660,6 |    — → 77,3 |         — → 30,9 | 14,1 → 109,7 | 24,2 → 11,7 | 440,2 → 229,6 |

Custo de quadro (proxy), com o orçamento de 6,06 ms na média e 16,67 ms no 1% mais lento:

| Controle       | Quadros | Média | Média dos 1% mais lentos |
| -------------- | ------: | ----: | -----------------------: |
| 27/12          |   1.291 |   7,4 |        84,1 (13 quadros) |
| Sem espelho, 1 |   1.426 |   5,9 |        71,6 (15 quadros) |
| Sem espelho, 2 |   1.411 |   6,1 |        76,4 (15 quadros) |
| Sem espelho, 3 |   1.402 |   6,1 |        75,5 (15 quadros) |

- **A conclusão principal continua de pé.** O anel nativo se move em cerca de 10 ms, e o que demora é o JavaScript e a montagem: a montagem chega entre 86 e 113 ms, e o desenho entre 141 e 187 ms.
- **O JS espera menos por CPU** (5 a 10 ms, contra 9 a 15), mas isso não encurtou a seta lenta no trace, que foi de 173 para 187 ms.
- **A seta lenta e a rápida já não são iguais.** A lenta gasta uns 22 ms a mais de JS e 30 ms a mais de JIT. O motivo não foi investigado.
- **A média do custo de quadro ficou em cima do orçamento**, um trace abaixo e dois acima. O 1% mais lento continua mais de quatro vezes acima.

Na tela, o controle sem espelho deu 194,6 ms de mediana e 491,9 ms de p95 nas setas simples, contra 271 e 1.136 abaixo. A tabela inteira está no [#4407](2026-12-27-tv-keydown-baseline.md).

**Como usar os números do `speed`.** Eles são todos de 27/12. Servem só contra o controle da mesma noite, e só pela direção: se o espelho rodou o tempo todo, os dois lados o tiveram. Não compare o `speed` de 27/12 com o controle novo. O #4703 precisa de um controle próprio, sem espelho. As duas coletas também diferem na versão do app (1143 e 1144), na hora e nos títulos, então a diferença entre elas não é só do espelho.

As seções abaixo descrevem a coleta de 27/12.

## Como reproduzir

Aparelho: Fire Stick AFTSS (Fire OS 7.7.1.8, Android 9), 1920 × 1080 a 59,94 Hz, protetor de tela desligado durante a coleta. App: `cloud.temestudo.finder.debug` versionCode 1143 (`1.2.0-beta.63`), SHA-256 `3a7730d363ceec5c99e246de2336341f242bcb705a9a5ea75abd7fc75962c35c`, gerado do `spec/4418-finder-responsiveness` com `-PfinderNoEngine` (esta máquina não tem Go) e `FINDER_UPDATES_URL` apontando para um endereço morto, para nenhuma atualização trocar o JS no meio. O versionCode subiu para 1143 só para instalar por cima do 1142 que estava no aparelho; o bundle de JS é o mesmo, byte a byte, do 1140. Perfil Ygor, com a Casa real. Coleta em 27/12/2026, das 23h10 às 23h58.

1. `node packages/finder/tv-latency-run.ts trace <pasta>` anda a rota de `tracePlan` (`packages/finder/tv-trace.ts`) sob `atrace -c -b 16384 -a cloud.temestudo.finder.debug sched gfx view input dalvik` e baixa o texto do trace.
2. `node packages/finder/tv-latency-run.ts trace-report <pasta>...` separa cada seta em etapas (`stages.json`) e imprime as medianas.
3. Para o efeito na tela, `record`, `analyze` e `report`, como no [#4407](2026-12-27-tv-keydown-baseline.md).

A rota do trace: OK no perfil e 8 s; uma seta à direita, uma à esquerda e uma para baixo, com 1,5 s cada; depois quatro setas à direita e quatro à esquerda em três ritmos, uma a cada 1.500 ms (lenta), 300 ms (rápida) e 150 ms (rajada). Cada toque dura 45 ms.

Gravações e traces mostram títulos da Casa de uma Pessoa real e ficam só neste PC, fora do repositório.

### Relógios

O trace usa o relógio `boot`. O apertador de teclas anota, junto do relógio monotônico, o `elapsedRealtimeNanos`, e a diferença põe cada tecla no relógio do trace. O `deliverInputEvent` do app aparece uns 2,6 ms depois da hora convertida; cada seta se ancora nele, numa janela de ±10 ms.

### Etapas

| Etapa              | De onde vem                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Anel nativo        | o primeiro `Choreographer#doFrame` do processo depois da tecla: o `FocusFinder` move o foco e o `FocusOutline` desenha o anel |
| Foco ao JS         | `FabricEventEmitter.receiveEvent` do `topFocus` na thread de UI                                                               |
| JS                 | o tempo da thread `mqt_v_js` nos estados do escalonador: na CPU, esperando CPU (acordada e sem núcleo) e bloqueada            |
| Montagem           | o `MountItemDispatcher::mountViews` que segue o foco                                                                          |
| Quadro da montagem | o `doFrame` que contém a montagem: duração e CPU da thread de UI dentro dele                                                  |
| Desenhado          | o fim do `DrawFrame` da RenderThread que segue a montagem                                                                     |
| JIT                | CPU da thread `Jit thread pool` entre a tecla e o desenho                                                                     |
| Maior vão          | o maior intervalo sem `DrawFrame` do app entre a tecla e o desenho                                                            |

**O que o trace não vê:** o rádio e o driver do controle (a tecla entra pelo `InputManager`), a GPU, a composição e o painel. "Desenhado" é o fim do `DrawFrame`, não a apresentação; a apresentação real vem do vídeo. O Hermes não escreve seções no trace, então os 70 ms de JS não se dividem entre o `onFocus`, o `openings` e o render do React.

## O caminho de uma seta, no controle

Medianas de 8 setas por ritmo, em ms depois da tecla, no estado de fábrica (`speed-profile`, instalado de novo antes de cada abertura):

| Setas                       | Anel nativo | Foco ao JS | Montagem | Quadro da montagem (UI CPU) | Desenhado | JS na CPU | JS esperando CPU | JS bloqueado |  JIT | Maior vão |
| --------------------------- | ----------: | ---------: | -------: | --------------------------: | --------: | --------: | ---------------: | -----------: | ---: | --------: |
| Lentas (1.500 ms)           |         8,1 |        7,5 |    103,7 |                 64,7 (57,0) |     173,2 |      72,6 |             15,4 |          9,2 | 52,4 |     117,2 |
| Rápidas (300 ms)            |        11,0 |       23,7 |     98,5 |                 45,8 (40,2) |     175,8 |      69,3 |             15,4 |          4,2 | 43,7 |      96,2 |
| Rajada (150 ms)             |        13,0 |       15,3 |     96,4 |                 43,5 (37,4) |      97,3 |      66,4 |              8,6 |          5,3 | 27,2 |      33,9 |
| Primeira depois da abertura |       106,3 |      556,8 |    570,9 |                106,8 (61,4) |     793,9 |         — |                — |         14,1 | 24,2 |     440,2 |

- **Lenta e rápida são iguais.** O trabalho do descanso (`REST_MS`) não está rodando quando a seta lenta chega: a thread de JS fica parada nos 100 ms antes dela. A seta a cada 300 ms custa o mesmo que a de 1.500 ms.
- **A rajada junta passos.** A tecla seguinte chega antes do desenho, e um quadro só mostra dois passos; por isso o desenho sai mais cedo e o vão é curto.
- **A primeira seta é outra coisa.** O JS ainda está ocupado com a abertura e só recebe o foco 557 ms depois. Na primeira seta, o JS não roda dentro da janela de despacho, por isso as colunas de JS ficam vazias.
- **Cada passo troca dois cartões.** O antigo vira `TitleCard` e o novo vira `WideCard` com `WideWords`: uns 19 `DELETE`, 22 `INSERT` e 26 `UPDATE_LAYOUT` por seta. O `traversal` e o `draw` dentro do quadro da montagem levam de 18 a 28 ms.
- **CPU e espera.** Dos ~100 ms entre a tecla e a montagem, o JS está na CPU uns 70 ms, espera núcleo uns 15 ms e fica bloqueado uns 5 a 9 ms. Os bloqueios aparecem como `monitor contention` com a thread principal e com as threads do OkHttp que baixam pôsteres.
- **O JIT soma 44 a 52 ms de CPU** em cada seta espaçada, nos mesmos 4 núcleos que o JS e a thread de UI usam.

## A hipótese: tirar o JIT do caminho

O trace aponta o JIT porque ele gasta de 44 a 52 ms de CPU por seta e coincide com a espera de CPU do JS e com o quadro da montagem. No Fire OS, o `speed-profile` compila antes só os métodos do perfil de base; o resto do caminho da montagem (Fabric, texto, layout) roda interpretado até o JIT o compilar, a cada abertura.

O candidato é o mesmo APK, compilado inteiro com `cmd package compile -m speed -f`. O controle é o mesmo APK instalado de novo (`speed-profile`, `reason=install`). Nenhum build novo, e a janela é a mesma: a rota de `launchPlan` do #4407, uma abertura por vez. A ordem das aberturas foi C, S, S, S (trace), S, C, C, C (trace), S; uma compilação que falhou por falta de memória (`run-from-apk`) ficou fora.

### Na tela (vídeo)

Três aberturas do controle (54 setas simples) e quatro com `speed` (72):

| Medida (ms)                                   |   Controle p50 | Controle p95 |    `speed` p50 | `speed` p95 |
| --------------------------------------------- | -------------: | -----------: | -------------: | ----------: |
| Primeira seta depois da abertura              |          1.141 |        1.674 |            849 |         912 |
| Setas à direita                               |            318 |          728 |            220 |         368 |
| Setas à esquerda                              |            239 |          666 |            200 |         442 |
| Todas as setas simples                        |            271 |        1.136 |            218 |         846 |
| Imagem pronta                                 |            566 |        1.595 |            481 |       1.229 |
| Rajada (falhas)                               | 422 (15 de 36) |            — | 223 (12 de 48) |           — |
| Vertical                                      |            524 |          817 |            441 |         697 |
| Segurar, da tecla à primeira mudança          |            136 |          566 |             48 |         183 |
| Abertura, do OK no perfil ao Início assentado |          2.549 |        2.882 |          1.648 |       2.133 |

A segunda seta de cada abertura mostra a diferença mais clara: 649, 265 e 444 ms no controle; 158, 181, 170 e 167 ms com `speed`. Nenhuma seta, nos dois lados, chegou a 100 ms. O anel saiu do lugar fixo antes do título novo em todas as 126.

### No trace

| Setas lentas                |    Controle |     `speed` |
| --------------------------- | ----------: | ----------: |
| JIT                         |        52,4 |         0,0 |
| Quadro da montagem (UI CPU) | 64,7 (57,0) | 37,0 (32,6) |
| JS na CPU                   |        72,6 |        66,9 |
| JS esperando CPU            |        15,4 |        15,1 |
| Desenhado                   |       173,2 |       144,6 |

Com `speed`, o quadro da montagem cai quase pela metade: era a thread de UI rodando o código de montagem interpretado. O JS, que roda no Hermes e não passa pelo ART, mal muda.

### Orçamento de quadro (proxy)

CPU da thread de UI no `doFrame` mais a da RenderThread no `DrawFrame` seguinte, por quadro, como no #4403. Não inclui a GPU nem o JS.

|           | Quadros | Média | Média dos 1% mais lentos |
| --------- | ------: | ----: | -----------------------: |
| Orçamento |         |  6,06 |                    16,67 |
| Controle  |   1.291 |   7,4 |        84,1 (13 quadros) |
| `speed`   |   1.412 |   5,9 |        60,2 (15 quadros) |

### O custo

A compilação `speed` levou 8 min no aparelho (o `dex2oat` sozinho, 487 s) e falha com o app aberto, por memória. A memória do app ficou igual: PSS total entre 285 e 325 MB nos dois lados, e o código mapeado entre 16 e 40 MB, sem um lado acima do outro.

## O que os outros fazem

- **Perfil de base.** O Android recomenda um [Baseline Profile](https://developer.android.com/topic/performance/baselineprofiles/overview) que cubra a jornada crítica, para que ela já esteja compilada na instalação. É o mesmo efeito do `speed`, sem os 8 min: compila só o caminho do Início, na instalação e pela loja. Pede uma mudança no build do app, e fica para um ticket.
- **Listas de TV.** O [react-tv-space-navigation](https://github.com/bamlab/react-tv-space-navigation) e o FlashList reciclam as células em vez de montar e desmontar: um passo muda as props de uma view que já existe. Aqui cada passo desmonta um cartão e monta outro tipo no lugar (`TitleCard` ⇄ `WideCard`), daí os 19 `DELETE` e 22 `INSERT`. É a próxima pergunta, mas é do JS e do React, não do Android.
- **O anel nativo** já se move no primeiro quadro, em 8 ms. O atraso está depois dele.

Este ticket não mudou nenhum fluxo do Finder: a matriz de paridade não se aplica.

## O que fica

- O JS (~70 ms de CPU por seta) é a maior etapa, e o trace não o divide. Medir o `onFocus`, o `openings` e o render com o profiler do Hermes é o próximo passo.
- O perfil de base da TV, com a jornada do Início, deve trazer a maior parte do ganho do `speed` sem os 8 min ([#4703](https://github.com/YgorPerez/filmes/issues/4703)).

## Ressalvas

- No Fire OS, o app às vezes pausa logo depois de abrir (`onHostResume` seguido de `onHostPause`) e o Fabric não monta até voltar. A coleta voltava com o menu rápido (segurar HOME) e um `am start`. Acontece também no build do #4635.
- O APK é assinado com a chave de debug e tem o sufixo `.debug`; o JS é o de release.
- Três e quatro aberturas por lado é pouco para o p95. As medianas e o trace apontam o mesmo lado.
