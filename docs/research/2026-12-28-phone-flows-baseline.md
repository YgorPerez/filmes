# Finder no celular · Os fluxos com login ([#4418](https://github.com/YgorPerez/filmes/issues/4418))

Esta é a linha de base dos fluxos do Finder no Redmi Note 11 Pro, sem nenhuma mudança no app. O relógio, a gravação e o custo dela são os do [#4425](2026-12-27-phone-launch-first-command.md). Aqui estão a rota e a resposta certa de cada fluxo, definidas antes de medir.

## A resposta certa de cada fluxo

O tempo vai do dedo descer, ou da tecla, até o primeiro quadro em que a região da resposta está como no fim da tentativa. Numa sequência rápida, conta a partir do último toque e só vale o quadro em que ela para. Num arrasto, e onde o filme continua andando, vale a primeira mudança da região. Uma região que termina como começou conta como falha.

| Fluxo                  | Rota                         | Resposta certa                                                            | Prontidão, à parte          |
| ---------------------- | ---------------------------- | ------------------------------------------------------------------------- | --------------------------- |
| Abertura (#4425)       | `record`, com login          | A aba tocada acesa na barra                                               | A tela inteira parada       |
| Início (#4427)         | `shelves`                    | A fileira ou a página segue o dedo; o título tocado abre; Voltar o mostra | Página e pôsteres parados   |
| Menu (#4430)           | `menu`                       | A aba tocada acesa; numa troca no meio do caminho, a última               | A página da aba parada      |
| Busca (#4433)          | `search`                     | O campo mostra o texto digitado                                           | Os resultados parados       |
| Título (#4436)         | `title-film`, `title-series` | O alto da página do título; a parte da aba tocada                         | A página parada             |
| Listas (#4439)         | `lists`                      | A lista segue o dedo; Voltar chega ao mesmo lugar                         | A lista parada              |
| Ajustes (#4442)        | `settings`                   | O interruptor no valor novo                                               | O valor ao reabrir a página |
| Player (#4445)         | `player`                     | O ícone de pausar ou reproduzir, os controles, a barra na posição nova    | O quadro do filme parado    |
| Perfil e Conta (#4448) | `account`                    | O alto da página aberta                                                   | A página parada             |
| Sessões (#4451)        | `sessions`                   | A aba acesa; a Sessão tocada aberta                                       | A página parada             |

A Conta usada é de verdade. Por isso nenhuma rota vota, cria ou apaga uma Sessão, nem entra no perfil de outra pessoa. O interruptor de Ajustes muda um número par de vezes e termina como estava.

## Como reproduzir

O login, a build e a preparação do aparelho são os do #4425. Os vídeos mostram títulos de uma Conta real e ficam só na máquina, fora do repositório.

1. `node packages/finder/phone-latency-run.ts screen-rehearse <fluxo> <ensaio> --package <pacote>` anda a rota uma vez, devagar, e guarda só o lugar de cada alvo, achado pelo `uiautomator`.
2. `screen-record <fluxo> <pasta> <ensaio> --package <pacote>` repete a rota nesses lugares, grava a tela e lê os quadros, o `gfxinfo` e a CPU de cada thread. `--no-video` mede sem gravar, e `--reduced-motion` desliga a animação durante a rota e devolve o valor depois.
3. `screen-analyze <pasta>` julga cada tentativa e monta `stills-*.png`: antes, na resposta e no fim. Confira nelas se o alvo era o certo.
4. `screen-report <pasta>...` junta as repetições.

As letras entram como teclas pelo despacho de entrada do Android. A medida não inclui o teclado da tela nem o atraso da tela sensível ao toque.

## Aparelho e condições

Valem para todos os fluxos deste documento.

- **Aparelho:** Redmi Note 11 Pro, LineageOS 16 (`lineage_viva-userdebug 16 BP2A.250605.031.A2`), 1080 × 2400 a 440 dpi, tela a 120 Hz, navegação por gestos, escala de animação padrão.
- **Build:** `cloud.temestudo.finder.debug` 1144 (`1.2.0-beta.61`), compilada em release do `80da217ad`, com a chave de debug e sem o motor de torrent. Para os quatro primeiros fluxos medidos, o código do app era o da ponta do spec. SHA-256 do APK: `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`.
- **Cache:** cada rodada começa com o app parado e com o cache de imagens e de dados que as rodadas anteriores deixaram.
- **Rede:** Wi-Fi a 433 Mbps (RSSI perto de −43 dBm), com o Tailscale ligado do começo ao fim. O servidor é o de produção.
- **Energia e calor:** carregando pelo USB, bateria a 34 °C, sem limite térmico (estado 0).

**Segunda leva.** Menu, Busca, Prateleiras e Listas foram medidos primeiro. Os outros fluxos usam o mesmo APK, para que todos se comparem, mas a ponta do spec já mudou o app depois dele. Quem for otimizar mede de novo, com a build atual, antes de mexer. Nesta leva o `adb` passa pelo Tailscale e o aparelho roda na bateria, sem carregar, entre 33 e 34 °C, em Sessões e em Perfil e Conta. Nos outros fluxos ele já carregava pelo USB, entre 34 e 36 °C.

**Guarda do perfil.** `--profile <nome>` faz cada rodada ler a tela antes do primeiro toque. Se o perfil aberto não for o indicado, ela para sem tocar em nada. A leitura usa o `uiautomator` e termina um segundo antes da primeira ação. Ajustes e o player conferem do mesmo jeito a página antes de tocar no que muda algo.

**O aparelho é dividido.** Antes de cada toque ou tecla, o tocador pergunta ao Android qual app está na frente e para se não for o Finder. A pergunta levou até 56 ms com o aparelho ocupado e acontece antes de o relógio do toque começar. Essa trava vale para Ajustes, o player, a abertura com login e duas das três rodadas de séries com vídeo.

**Rodadas refeitas.** Outro agente usou o aparelho entre 11h50 e 11h55 de 28/12. Tudo o que foi gravado das 11h49 às 11h56 saiu das tabelas e foi refeito: a rodada de filmes sem vídeo e três de séries. Uma das refeitas caiu quando outro app foi aberto no meio dela, e também foi refeita. Entre 11h55 e 12h08 houve ainda duas leituras curtas de outro agente. Nesse intervalo só uma rodada destoou: em séries, a primeira página ficou pronta em 1372 ms, contra 571 e 572 ms nas outras duas. Ela foi refeita uma vez.

O espelhamento de tela do T3 ficou desligado em todas as rodadas. Cada fluxo tem rodadas com vídeo, que dão os tempos, e uma sem vídeo, que mostra se gravar atrasa o app.

**O custo dos quadros é uma aproximação.** Ele vem do `gfxinfo` e vai do começo do quadro na thread de interface até o fim no RenderThread. Inclui esperas e deixa de fora o JavaScript antes do quadro e o tempo próprio da GPU. As metas são 6,06 ms de média (165 FPS) e 16,67 ms na média do 1% mais lento (60 FPS). "Dentro" ou "fora" diz só o que essa aproximação mostra.

## Menu e transições (#4430)

**Nenhuma troca de aba respondeu em até 100 ms.** Tocar numa aba a acende em 269 ms na mediana. Voltar ao Início leva 150 ms. O último destino venceu nas 15 trocas pedidas no meio do caminho, e nenhum comando se perdeu.

| Ação                             | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| -------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada  |        3 | 666 | 685 |  685 |       0,0% |      0 |                        — |                        — |
| Tocar uma aba                    |       60 | 269 | 407 |  685 |       0,0% |      0 |                289 / 996 |                200 / 466 |
| Trocar de aba no meio do caminho |       15 | 233 | 308 |  308 |       0,0% |      0 |                213 / 292 |                112 / 167 |
| Voltar ao Início                 |        9 | 150 | 185 |  185 |       0,0% |      0 |                150 / 185 |                150 / 185 |

| Quadros (aproximação)            | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| -------------------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Tocar uma aba                    |    2783 |  18,2 |                  160,3 | fora            | fora             |
| Trocar de aba no meio do caminho |     749 |  16,6 |                  106,6 | fora            | fora             |
| Voltar ao Início                 |     372 |  18,9 |                   96,6 | fora            | fora             |
| Todas                            |    3904 |  17,9 |                  146,7 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 46 ms (p50) e 150 ms (p95) gravando, 45 e 143 ms sem gravar.
CPU do JS por ação, p50: Tocar uma aba 159 ms, Trocar de aba no meio do caminho 279 ms, Voltar ao Início 249 ms.

Foram três rodadas com vídeo, uma sem e uma com a animação reduzida.

- **O primeiro toque em Explorar é o pior:** de 583 a 685 ms, contra 260 a 326 ms nas visitas seguintes.
- **A primeira visita a Amigos demora a ficar pronta:** a aba acende em cerca de 200 ms, mas os dados só chegam entre 1,8 e 2,0 s. Em Sessões, entre 0,8 e 1,0 s. Nas visitas seguintes, a página fica pronta quase junto com a aba.
- **Animação reduzida não muda a resposta:** 269 ms na mediana de 20 toques e 153 ms em Voltar.
- **O JavaScript ocupa boa parte da espera:** cerca de 160 ms de CPU por toque na mediana e 750 a 825 ms na primeira visita a Amigos.

Explorar estava com os filtros Séries e Anime ligados nessas rodadas.

### A aba acende antes da página (#4816)

**A aba tocada agora acende em 124 ms na rota do menu, contra 295 ms antes, e em 95 ms nos toques depois da abertura, contra 263 ms (medianas).** A página fica pronta no mesmo tempo. A meta de 100 ms em 95% dos comandos continua aberta.

Duas causas se somavam, e consertar só a primeira não mostrou ganho:

1. O toque trocava a aba e a página num desenho só, e a barra esperava a página inteira montar. Agora ele desenha a barra e pede a página logo depois.
2. O `Pressable` do React Native mantém o destaque por pelo menos 130 ms, por cima da aba já acesa. Na barra do celular, o destaque agora acaba com o dedo. A TV segue como estava, porque ali a aba acende pelo foco.

O pedido 537 do `devq` alternou A D D A A D no Redmi, com login. A é o `375837eac` e D, a mudança. A regra foi escrita na issue antes de medir. Tempos em ms:

| Medida                                  | Amostras por versão | A, p50 / p95 / pior | D, p50 / p95 / pior |
| --------------------------------------- | ------------------: | ------------------: | ------------------: |
| Tocar uma aba                           |                 120 |    295 / 442 / 1296 |     124 / 138 / 149 |
| Tocar uma aba, até a página pronta      |                 120 |   287 / 1160 / 1321 |   291 / 1112 / 1288 |
| Trocar no meio do caminho               |                  30 |     309 / 338 / 365 |     269 / 331 / 340 |
| Trocar no meio, até a página pronta     |                  30 |     609 / 732 / 860 |     500 / 695 / 708 |
| Voltar ao Início                        |                  18 |     207 / 308 / 308 |     187 / 244 / 244 |
| Toques depois da abertura, fria e morna |                  96 |     263 / 392 / 472 |      95 / 126 / 151 |

- **O ganho se repetiu nas três rodadas de cada versão.** A mediana de tocar uma aba foi 301, 280 e 300 ms em A, e 124, 125 e 124 ms em D.
- **Até 100 ms:** 4 de 120 toques na rota do menu e 64 de 96 depois da abertura. Em A, nenhum.
- **A CPU do JavaScript não mudou:** 133 ms por toque em A e 130 ms em D. O trabalho é o mesmo, em outra ordem.
- **Os arrastos ficam dentro da regra:** o custo médio do quadro foi de 13,2 para 13,9 ms, com limite de 10%. As duas metas de quadros continuam abertas.
- **Numa troca no meio do caminho, a barra começa a mudar mais tarde:** 330 ms contra 279 ms. Ela termina na aba certa antes, e a regra mede o fim.
- **A barra não volta à aba anterior, e o destaque não reaparece,** na gravação conferida. Tocar em Explorar e apertar Voltar em seguida terminou no Início nas cinco vezes.
- **O `devq` marcou a sessão da comparação como interrompida,** porque o agente que cuidava dela parou por limite de uso. A comparação terminou sozinha, com as 24 etapas completas e nenhuma refeita.

**Compare só A com D.** As duas versões são o APK do ramo, que é depurável, e o Android roda um app assim bem mais devagar: a abertura fria leva 1,2 s até o primeiro quadro, contra 0,24 s na linha de base deste documento, que não era depurável. Os tempos no app publicado devem ser menores, mas não foram medidos.

**As tentativas que não passaram (pedido 526, A B C, C B A, B A C).** B só acendia a barra antes, com o destaque de 130 ms: 290 ms contra 273 ms em A, sem ganho. C também encurtava o destaque e chegou a 122 ms, mas a página ficava pronta 26 ms mais tarde, acima do limite de 16,7 ms, porque o pedido dela esperava um temporizador. D pede a página assim que a barra é desenhada.

## Busca (#4433)

**Uma letra aparece no campo em 42 ms na mediana, mas a primeira, com o campo vazio, demora de 196 a 404 ms.** As outras 24 letras apareceram todas em até 51 ms. Nenhum resultado antigo substituiu o mais novo: a lista final foi sempre a do último texto, também ao digitar e apagar a 120 ms por letra. Todo resultado tocado abriu o título certo.

| Ação                                | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ----------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada     |        3 | 407 | 411 |  411 |       0,0% |      0 |                        — |                        — |
| Tocar o campo, até o teclado aberto |        3 | 407 | 411 |  411 |       0,0% |      0 |                407 / 411 |                275 / 295 |
| Digitar uma letra                   |       30 |  44 | 383 |  404 |      80,0% |      0 |                383 / 525 |                 44 / 250 |
| Apagar uma letra                    |        9 |  40 |  51 |   51 |     100,0% |      0 |                268 / 328 |                  40 / 51 |
| Digitar “matrix” a 120 ms por letra |        3 | 313 | 320 |  320 |       0,0% |      0 |                280 / 428 |                117 / 142 |
| Abrir um resultado                  |        9 | 257 | 315 |  315 |       0,0% |      0 |                454 / 565 |                208 / 267 |
| Voltar aos resultados               |        9 | 222 | 258 |  258 |       0,0% |      0 |                222 / 258 |                222 / 258 |
| Digitar um nome que não existe      |        3 | 149 | 150 |  150 |       0,0% |      0 |                124 / 142 |                  33 / 42 |
| Apagar tudo a 120 ms por letra      |        3 |  48 |  58 |   58 |     100,0% |      0 |                240 / 274 |                  48 / 48 |

| Quadros (aproximação)               | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| ----------------------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Tocar o campo, até o teclado aberto |      20 |  19,2 |                   26,8 | fora            | fora             |
| Digitar uma letra                   |     523 |  27,7 |                  198,4 | fora            | fora             |
| Apagar uma letra                    |      73 |  31,6 |                  151,7 | fora            | fora             |
| Digitar “matrix” a 120 ms por letra |     101 |  35,0 |                  147,8 | fora            | fora             |
| Abrir um resultado                  |     691 |  14,7 |                  117,2 | fora            | fora             |
| Voltar aos resultados               |     382 |  17,4 |                  117,5 | fora            | fora             |
| Digitar um nome que não existe      |     158 |  16,9 |                   48,0 | fora            | fora             |
| Apagar tudo a 120 ms por letra      |      84 |  21,8 |                  108,5 | fora            | fora             |
| Todas                               |    2032 |  20,6 |                  169,1 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 45 ms (p50) e 226 ms (p95) gravando, 47 e 229 ms sem gravar.
CPU do JS por ação, p50: Tocar o campo, até o teclado aberto — ms, Digitar uma letra 269 ms, Apagar uma letra 131 ms, Digitar “matrix” a 120 ms por letra 1068 ms, Abrir um resultado 344 ms, Voltar aos resultados 115 ms, Digitar um nome que não existe 1334 ms, Apagar tudo a 120 ms por letra 442 ms.

- **Resposta e resultados são medidas separadas.** A resposta é o texto no campo. "Página pronta" são os resultados parados, já com a espera da rede, que esta medida não separa do trabalho do app.
- **Digitar rápido atrasa o texto:** com "matrix" a 120 ms por letra, a palavra completa só aparece de 286 a 320 ms depois da última tecla, e o JavaScript usa cerca de 1,07 s de CPU na sequência.
- **O cursor do campo fica de fora.** Ele pisca a cada meio segundo, e a análise o acha e ignora em cada tentativa.
- **Cada sequência rápida tem só três amostras,** uma por rodada. Nelas, o p95 é o pior caso.

Foram três rodadas com vídeo e uma sem.

## Fileiras do Início (#4427)

**O movimento começa em até 72 ms, mas abrir um título leva 246 ms e voltar, 169 ms (medianas).** Os 66 arrastos e lançamentos responderam em até 100 ms. As 30 aberturas e voltas, não. O título tocado abriu nas 15 vezes, e Voltar mostrou o Início na mesma altura, com a fileira no mesmo lugar.

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 |  45 |  45 |   45 |     100,0% |      0 |                        — |                        — |
| Arrastar uma fileira            |       30 |  60 |  72 |   72 |     100,0% |      0 |                304 / 560 |                  60 / 72 |
| Abrir um título                 |       15 | 246 | 316 |  316 |       0,0% |      0 |               420 / 1120 |                200 / 267 |
| Voltar ao Início                |       15 | 169 | 306 |  306 |       0,0% |      0 |                169 / 306 |                169 / 306 |
| Lançar a página                 |       18 |  59 |  72 |   72 |     100,0% |      0 |              1477 / 1512 |                  59 / 72 |
| Lançar a página de volta        |        6 |  55 |  71 |   71 |     100,0% |      0 |              1477 / 1484 |                  55 / 71 |
| Lançar uma fileira              |       12 |  62 |  69 |   69 |     100,0% |      0 |                515 / 519 |                  62 / 69 |

| Quadros (aproximação)    | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| ------------------------ | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Arrastar uma fileira     |    1259 |  16,2 |                   39,4 | fora            | fora             |
| Abrir um título          |     731 |  19,6 |                  143,7 | fora            | fora             |
| Voltar ao Início         |     635 |  19,1 |                  148,2 | fora            | fora             |
| Lançar a página          |    4096 |  11,6 |                   51,9 | fora            | fora             |
| Lançar a página de volta |    1386 |  11,1 |                   25,6 | fora            | fora             |
| Lançar uma fileira       |     854 |  13,6 |                   40,8 | fora            | fora             |
| Todas                    |    8961 |  13,6 |                   88,1 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 61 ms (p50) e 193 ms (p95) gravando, 61 e 220 ms sem gravar.
CPU do JS por ação, p50: Arrastar uma fileira 86 ms, Abrir um título 282 ms, Voltar ao Início 130 ms, Lançar a página 273 ms, Lançar a página de volta 204 ms, Lançar uma fileira 70 ms.

- **O primeiro título de cada rodada é o mais lento:** de 299 a 316 ms, contra 208 a 271 ms nos seguintes.
- **Num arrasto, a resposta é o primeiro movimento.** "Página pronta" inclui o dedo na tela e a página parando depois dele.
- **O que faltou:** as fileiras foram até a segunda tela de pôsteres, não até o fim, e a página não chegou ao fundo. Pôster em branco durante um lançamento também não foi medido.

Foram três rodadas com vídeo e uma sem.

### Abertura de um título pela fileira (#4871)

No Redmi, o Início continuava montado no React, mas o Android trocava o contêiner nativo da página ao ocultá-la. Em oito aberturas e oito voltas com instrumentação no app, a mediana foi de 315 views sob os pôsteres removidas e recolocadas por troca. Ao abrir, a função do toque começou aos 32 ms, o pedido ao roteador aos 44 ms, o desenho do título aos 69 ms e a montagem nativa do quadro mais caro aos 113 ms. O intervalo entre a primeira remoção observada na raiz ou nos pôsteres e a última recolocação durou 38 ms ao abrir e 49 ms ao voltar. Ele pode incluir outro trabalho.

Impedir uma renderização do Início enquanto o roteador aguardava não trouxe ganho consistente no aparelho. Os cartões já não renderizavam nesse intervalo. Em outro teste, mantivemos o contêiner da raiz na árvore nativa, sem mudar a janela de pôsteres. Foram quatro rodadas alternadas no mesmo Redmi, com dados sintéticos e imagens locais, sem as sondas acima. As duas versões partiram de `f045ec9`, antes da correção do Voltar durante a abertura (#5429).

| Comando               | Por versão | Base p50 / p95 (ms) | Raiz estável p50 / p95 (ms) |
| --------------------- | ---------: | ------------------: | --------------------------: |
| Abrir um título       |         10 |       199,1 / 263,4 |               173,7 / 227,1 |
| Voltar ao Início      |         10 |       185,7 / 254,7 |               189,3 / 244,1 |
| Arrastar uma fileira  |         20 |         49,6 / 60,8 |                 53,4 / 62,9 |
| Lançar a página       |         12 |         49,7 / 59,2 |                 53,0 / 64,6 |
| Inverter o lançamento |          4 |         56,6 / 58,2 |                 51,6 / 59,9 |

O título apareceu antes em 9 dos 10 pares. A página inteira estabilizou em 374 e 390 ms (p50). Voltar foi mais rápido em 5 dos 10 pares. Nas duas versões, só os 36 gestos de 56 comandos responderam em até 100 ms. A média por quadro e a dos 1% mais lentos passaram de 14,3 e 98,3 ms para 14,4 e 94,3 ms. A distância dos lançamentos variou. Excluímos o lançamento horizontal em coordenada fixa porque podia atingir o destaque.

A imagem do Início coincidiu antes e depois das 20 voltas. A fileira partia do início, então só a história verificou a volta com deslocamento horizontal diferente de zero. Não vimos pôster em branco ou trocado nos 96 quadros amostrados. Intervalos curtos e o efeito da rede continuam sem medição.

#### Confirmação com a correção do Voltar (#5443)

No Redmi, comparamos a base `dbade31af` (A) com a raiz estável (B), na ordem A/B/B/A, só com a massa sintética. Antes do teste, definimos que a abertura precisava melhorar nos dois pares e ganhar ao menos 10 ms no p50 conjunto. Uma piora acima de 16,7 ms no p50 ou p95 da estabilização do título ou de Voltar impediria a recomendação. Cada versão teve dez aberturas e dez voltas. Com essa amostra, o p95 é o máximo.

- O título apareceu antes nos dez pares. O p50 e o p95 passaram de 211,5 e 259,5 ms para 180,8 e 237,2 ms. A tela inteira estabilizou em 390,9 e 551,0 ms na base e 391,7 e 562,1 ms com a raiz estável.
- Voltar foi mais rápido em seis pares. O p50 caiu de 197,2 para 175,9 ms, mas o p95 subiu de 274,1 para 296,1 ms. **A piora de 22 ms ultrapassou o limite.** A primeira volta foi a mais lenta em cada rodada, com 274,1, 229,9, 296,1 e 247,7 ms, respectivamente.
- Só os 16 gestos de 36 comandos por versão responderam em até 100 ms. O p50 e o p95 dos oito arrastos passaram de 54,5 e 62,6 ms para 52,7 e 60,7 ms. O pior arrasto demorou mais para parar (522,8 para 632,6 ms). O custo médio por quadro e o dos 1% mais lentos passaram de 15,6 e 131,9 ms para 15,3 e 115,4 ms.
- A imagem voltou à posição anterior nas 20 voltas. Em um teste separado com o primeiro pedido retido por 35 s, Voltar antes da chegada preservou o deslocamento nos dois eixos e não mostrou aviso de saída. A escolha seguinte prevaleceu ao liberar a fila. O quadro exato da liberação ficou sem registro.

**Decisão do #5424.** Retiramos a raiz estável. Na rodada #279, a diferença entre os máximos de Voltar foi de 22,05 ms. Até o instante previsto para o início do quadro, a diferença já era de 38,67 ms. A candidata recuperou 16,62 ms até a apresentação. Na rodada #512, a montagem da primeira volta consumiu mais CPU na segunda partida de cada par, tanto na ordem BA quanto na AB. Essa rodada não mediu a apresentação da imagem. Os dados não isolam a causa da piora. A história `PhoneShelfReturn` continua verificando o título, a atualização da página e a posição nos dois eixos.

#### Primeira volta ao Início

Em oito partidas independentes (AB, BA, BA, AB), medimos três voltas por partida, com sondas só no app e sem lançamentos da página. Comparamos a primeira com a média das duas seguintes. A mediana dessa diferença foi de 56,8 ms na base e 29,9 ms com a raiz estável. Nas oito partidas, o desenho do quadro mais caro, de `DrawStart` a `SyncQueued`, custou ao menos 10 ms a mais na primeira volta. O acréscimo mediano foi de 18,9 e 21,1 ms. Isso localiza a etapa, mas não identifica uma rotina de inicialização.

O Android retirou e recolocou 45 contêineres de pôster por volta na base e nenhum na candidata. As 315 views do teste anterior incluíam os descendentes. Na primeira volta, a montagem pelo Fabric no quadro mais caro caiu de 98,7 para 54,3 ms. Não se repetiu uma piora superior a 16,7 ms na mesma etapa em pelo menos três dos quatro pares. A demora antes do quadro mais caro na comparação anterior continua sem explicação. O resultado negativo permanece.

Ao fim desse teste curto, o processo com a raiz estável usava de 23 a 30 MiB a mais de memória proporcional em cada par. Havia 629 views em vez de 627. As rodadas mais longas, sem sondas e com lançamentos, terminaram com totais semelhantes entre versões. As leituras foram feitas depois da gravação, sem controlar o repouso e sem guardar a divisão por categoria.

Em seguida, repetimos a comparação de memória na ordem A/B/B/A com os mesmos APKs sem sondas da medição de tempo. Foram seis ciclos de abrir e voltar por partida, sem lançamento ou gravação. Medimos a memória proporcional do processo após cerca de oito segundos de repouso antes do primeiro ciclo e depois de um, três e seis ciclos, e novamente após mais 30 segundos. A diferença inicial entre versões foi menor que 1 MiB nos dois pares. Após seis ciclos, a raiz estável usava 15,5 e 1,9 MiB a menos. Após o repouso adicional, usava 10,5 e 3,8 MiB a menos. O heap nativo explicou a maior parte da diferença no primeiro par, mas não no segundo. A memória gráfica variou menos de 0,02 MiB entre versões.

Não se repetiu uma diferença sustentada de pelo menos 10 MiB nos dois pares nem um aumento relativo dessa ordem entre o primeiro e o sexto ciclo. O processo manteve uma atividade e o mesmo número de views em cada versão. A verificação do alvo consultou a árvore da interface entre as amostras, e os dados do app persistiram entre partidas. O teste não explica a diferença vista com as sondas nem mede sessões longas ou imagens pela rede.

### Manter o tamanho da página de baixo (#4871, #6145)

**Retiramos a mudança.** Em vez de esconder a página com `display: none`, H a deixava transparente, com o mesmo tamanho e sem receber toques ou foco do leitor de tela. Isso evitava refazer o layout ao voltar. O ganho se repetiu, mas a abertura de Reprodução ultrapassou o [limite de piora de 16,7 ms](https://github.com/YgorPerez/filmes/issues/4871#issuecomment-8260610205).

No Redmi, o pedido 596 comparou a base A (`92b76ad50`) e H (`32085f812`) na ordem A H H A A H, com duas gravações da rota `pages` por rodada. Os 336 comandos responderam. Em cada par, a mediana do Voltar caiu, de 333,7 para 196,0 ms, de 332,5 para 190,6 ms e de 336,6 para 186,9 ms.

Medianas em ms, da base para H, com 24 idas e voltas por versão em cada origem de Título e 18 em cada tela de ajustes.

- Título pela prateleira abriu em 319,1 → 252,0 e voltou em 289,3 → 156,5.
- Título por Explorar abriu em 351,3 → 232,5 e voltou em 357,6 → 201,8.
- Ajustes abriu em 249,7 → 238,1 e voltou em 237,0 → 118,9.
- Reprodução abriu em 482,7 → 525,2 e voltou em 561,6 → 550,6.

Nas 84 aberturas por versão, o p95 da resposta subiu de 524,0 para 551,6 ms. Em Reprodução, a pior abertura (2.731,5 ms) e a pior volta (1.642,2 ms) ocorreram em sequência na mesma gravação de H. Com 18 voltas, o p95 é o máximo. A causa desse episódio segue em aberto. A piora da mediana de abertura de Reprodução por si só reprova H.

O custo médio por quadro registrado subiu de 16,67 para 19,03 ms (+14,1%, limite de 10%). Dividimos a soma dos custos pelo total de quadros em cada versão. As voltas à prateleira contribuíram com 768 quadros em A e apenas 24 em H. A mediana da memória ao fim da rota caiu de 551.153 para 509.803 KiB. Conta e Sessão ficaram fora por falta de acesso no perfil de teste.

## Listas (#4439)

**A lista começa a se mover em até 77 ms, mas abrir um título leva 236 ms e voltar, 238 ms (medianas).** Os 44 arrastos e lançamentos que moveram a lista responderam em até 100 ms. As 24 aberturas e voltas, não. O mesmo título abriu nas 12 vezes, e Voltar chegou à mesma altura da lista.

| Ação                                 | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------------ | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada      |        3 |  58 |  64 |   64 |     100,0% |      0 |                        — |                        — |
| Arrastar a lista                     |       20 |  53 |  75 |   77 |     100,0% |      0 |              1062 / 1082 |                  53 / 77 |
| Puxar a lista já no fim ou no começo |       52 |  66 |  81 |   83 |     100,0% |      0 |                    — / — |                  66 / 83 |
| Abrir um título                      |       12 | 236 | 377 |  377 |       0,0% |      0 |                526 / 761 |                192 / 325 |
| Voltar à lista                       |       12 | 238 | 346 |  346 |       0,0% |      0 |                238 / 346 |                238 / 346 |
| Lançar a lista                       |       24 |  59 |  67 |   70 |     100,0% |      0 |                909 / 918 |                  59 / 70 |

| Quadros (aproximação)                | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| ------------------------------------ | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Arrastar a lista                     |    3179 |  10,3 |                   34,5 | fora            | fora             |
| Puxar a lista já no fim ou no começo |    5873 |  13,0 |                   52,0 | fora            | fora             |
| Abrir um título                      |     978 |  15,7 |                  166,9 | fora            | fora             |
| Voltar à lista                       |     534 |  15,6 |                  112,8 | fora            | fora             |
| Lançar a lista                       |    3609 |  11,1 |                   33,7 | fora            | fora             |
| Todas                                |   14173 |  12,2 |                   66,9 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 65 ms (p50) e 238 ms (p95) gravando, 63 e 279 ms sem gravar.
CPU do JS por ação, p50: Arrastar a lista 129 ms, Puxar a lista já no fim ou no começo 22 ms, Abrir um título 350 ms, Voltar à lista 148 ms, Lançar a lista 120 ms.

- **Puxar a lista no limite fica à parte.** Em 52 tentativas ela já estava no fim ou no começo, e a resposta é só o efeito da borda. Essas tentativas não contam como movimento, mas estão na linha "Todas".
- **A memória sobe e não volta.** O total do app (PSS) começa entre 321 e 334 MB em Explorar. Depois dos arrastos, de abrir quatro títulos e de descer a lista, fica entre 391 e 398 MB. No fim, de volta ao começo da lista, entre 383 e 390 MB. São quatro rodadas, com três leituras em cada. Elas não dizem se a memória continuaria subindo.
- **O que faltou:** a lista tinha 24 títulos, cerca de três telas, porque a rota não toca em "Mais resultados". Uma lista de muitas telas não foi medida.

Foram três rodadas com vídeo e uma sem.

## Sessões (#4451)

**Rolar a lista responde em até 69 ms, mas abri-la leva 239 ms, abrir uma Sessão, 456 ms, e voltar, 199 ms (medianas).** Os 42 arrastos e lançamentos responderam em até 100 ms. As 45 aberturas e voltas, não. A mesma Sessão abriu nas 15 vezes.

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 | 220 | 227 |  227 |       0,0% |      0 |                        — |                        — |
| Abrir a lista de Sessões        |       15 | 239 | 282 |  282 |       0,0% |      0 |               247 / 1277 |                175 / 225 |
| Abrir uma Sessão                |       15 | 456 | 685 |  685 |       0,0% |      0 |                456 / 702 |                233 / 492 |
| Voltar à lista                  |       15 | 199 | 273 |  273 |       0,0% |      0 |                199 / 273 |                199 / 273 |
| Arrastar a lista                |       24 |  57 |  67 |   69 |     100,0% |      0 |              1025 / 1145 |                  57 / 69 |
| Lançar a lista para baixo       |        9 |  55 |  61 |   61 |     100,0% |      0 |              1171 / 1198 |                  55 / 61 |
| Lançar a lista para cima        |        9 |  59 |  66 |   66 |     100,0% |      0 |              1182 / 1258 |                  59 / 66 |

| Quadros (aproximação)     | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| ------------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Abrir a lista de Sessões  |     727 |  14,1 |                  129,5 | fora            | fora             |
| Abrir uma Sessão          |     741 |  12,5 |                   77,4 | fora            | fora             |
| Voltar à lista            |     670 |  12,5 |                  119,4 | fora            | fora             |
| Arrastar a lista          |    3840 |   9,3 |                   20,2 | fora            | fora             |
| Lançar a lista para baixo |    1687 |   9,4 |                   22,6 | fora            | fora             |
| Lançar a lista para cima  |    1730 |   9,0 |                   19,3 | fora            | fora             |
| Todas                     |    9395 |  10,1 |                   74,8 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 58 ms (p50) e 212 ms (p95) gravando, 58 e 296 ms sem gravar.
CPU do JS por ação, p50: Abrir a lista de Sessões 288 ms, Abrir uma Sessão 181 ms, Voltar à lista 86 ms, Arrastar a lista 157 ms, Lançar a lista para baixo 160 ms, Lançar a lista para cima 188 ms.

- **O toque aparece logo, a página não.** O cartão muda em 49 ms (p50) e 56 ms (pior), mas a Sessão só abre em 456 ms.
- **A lista chega antes da aba acesa.** Da segunda abertura em diante, a lista aparece um ou dois quadros antes de a aba acender. A resposta conta a aba, por isso às vezes vem depois da página pronta.
- **A primeira abertura espera os dados.** Ela mostra o esqueleto da página, e a lista fica pronta entre 853 e 1277 ms. As outras 12 ficam prontas em até 266 ms.
- **O que faltou:** votar, avançar para o próximo título e receber o voto de outra pessoa. As Sessões da Conta são de verdade, então isso precisa de uma Sessão de teste.

## Perfil e Conta (#4448)

**Nenhuma página abre em até 100 ms: Você leva 219 ms, Ajustes, 211 ms, Conta, 355 ms, e voltar, 162 ms (medianas).** As 75 ações abriram a página certa, sempre no perfil indicado.

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 | 313 | 316 |  316 |       0,0% |      0 |                        — |                        — |
| Abrir Você                      |       15 | 219 | 316 |  316 |       0,0% |      0 |                210 / 421 |                150 / 258 |
| Abrir Ajustes                   |       15 | 211 | 242 |  242 |       0,0% |      0 |                211 / 242 |                150 / 183 |
| Abrir Conta                     |       15 | 355 | 607 |  607 |       0,0% |      0 |                355 / 607 |                167 / 383 |
| Voltar                          |       30 | 162 | 239 |  256 |       0,0% |      0 |                162 / 247 |                162 / 256 |

| Quadros (aproximação) | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| --------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Abrir Você            |     731 |  11,6 |                  100,0 | fora            | fora             |
| Abrir Ajustes         |     700 |   8,6 |                   58,2 | fora            | fora             |
| Abrir Conta           |     744 |  10,7 |                   91,4 | fora            | fora             |
| Voltar                |    1359 |   9,7 |                   77,7 | fora            | fora             |
| Todas                 |    3534 |  10,1 |                   86,0 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 66 ms (p50) e 230 ms (p95) gravando, 56 e 218 ms sem gravar.
CPU do JS por ação, p50: Abrir Você 215 ms, Abrir Ajustes 146 ms, Abrir Conta 200 ms, Voltar 83 ms.

- **O toque aparece logo em Ajustes e Conta.** A linha tocada muda em 66 ms e 52 ms (p50), sempre em até 77 ms. O resto do tempo é a página nova.
- **A primeira abertura de Conta é a mais lenta.** Leva entre 576 e 607 ms. As outras 12 ficam entre 316 e 443 ms.
- **A primeira abertura de Você também.** Responde entre 277 e 316 ms e fica pronta entre 386 e 421 ms.
- **O que faltou:** trocar de perfil e conferir se o conteúdo acompanha. Os perfis desta Conta são de Pessoas de verdade, então isso precisa de perfis de teste.

## Páginas de título (#4436)

**Nenhuma ação responde em até 100 ms: abrir um filme leva 235 ms, uma série, 237 ms, e trocar de seção, 263 e 217 ms (medianas).** As 126 ações chegaram à página ou à seção certa, e Voltar devolveu à mesma lista. Duas trocas seguidas, a 120 ms uma da outra, terminaram na segunda seção nas 12 vezes.

### Filmes

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 | 315 | 323 |  323 |       0,0% |      0 |                        — |                        — |
| Abrir um filme                  |       15 | 235 | 323 |  323 |       0,0% |      0 |                398 / 648 |                183 / 258 |
| Voltar                          |       15 | 241 | 355 |  355 |       0,0% |      0 |                241 / 355 |                241 / 355 |
| Trocar de seção                 |       27 | 263 | 371 |  376 |       0,0% |      0 |                263 / 371 |                192 / 300 |
| Duas trocas seguidas            |       12 | 227 | 296 |  296 |       0,0% |      0 |                227 / 296 |                125 / 183 |

| Quadros (aproximação) | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| --------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Abrir um filme        |     738 |  13,7 |                   92,5 | fora            | fora             |
| Voltar                |     627 |  14,5 |                  140,6 | fora            | fora             |
| Trocar de seção       |     119 |  35,3 |                  116,6 | fora            | fora             |
| Duas trocas seguidas  |      79 |  33,3 |                  107,6 | fora            | fora             |
| Todas                 |    1563 |  16,6 |                  121,2 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 59 ms (p50) e 297 ms (p95) gravando, 58 e 245 ms sem gravar.
CPU do JS por ação, p50: Abrir um filme 303 ms, Voltar 134 ms, Trocar de seção 170 ms, Duas trocas seguidas 157 ms.

### Séries

| Ação                            | Amostras | p50 |  p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | ---: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 | 272 |  306 |  306 |       0,0% |      0 |                        — |                        — |
| Abrir uma série                 |       15 | 237 | 2590 | 2590 |       0,0% |      0 |               387 / 2590 |               183 / 1450 |
| Voltar                          |       15 | 244 | 1986 | 1986 |       0,0% |      0 |               244 / 1986 |               244 / 1500 |
| Trocar de seção                 |       27 | 217 |  286 |  291 |       0,0% |      0 |                217 / 286 |                142 / 225 |

| Quadros (aproximação) | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| --------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Abrir uma série       |     773 |  12,8 |                   73,4 | fora            | fora             |
| Voltar                |     636 |  15,1 |                  138,7 | fora            | fora             |
| Trocar de seção       |     250 |  16,6 |                   87,1 | fora            | fora             |
| Todas                 |    1659 |  14,3 |                  114,0 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 60 ms (p50) e 258 ms (p95) gravando, 60 e 329 ms sem gravar.
CPU do JS por ação, p50: Abrir uma série 364 ms, Voltar 118 ms, Trocar de seção 112 ms.

- **Primeiro vem um esqueleto.** A resposta é o alto da página com o pôster e o nome. A página completa chega em cerca de 390 ms (p50), e na primeira abertura de cada rodada em até 648 ms nos filmes.
- **O app perdeu o servidor em uma rodada de séries.** Ele mostrou "Sem conexão · salvo em 28/12/2026" por alguns segundos. Dela vêm os três piores tempos: uma página pronta em 1922 ms, uma volta em 1986 ms e uma abertura em 2590 ms. É o que uma Pessoa veria, então a rodada ficou. Sem essas três, a pior abertura é de 306 ms e a pior volta, de 336 ms.
- **O que faltou:** a imagem da capa não foi medida à parte da página.

## Ajustes (#4442)

**O interruptor leva 190 ms para mudar, e abrir Reprodução, 391 ms (medianas).** Só 3 das 75 ações responderam em até 100 ms. Um dos 36 toques no interruptor não teve efeito visível.

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 | 220 | 267 |  267 |       0,0% |      0 |                        — |                        — |
| Abrir Ajustes                   |        3 | 220 | 267 |  267 |       0,0% |      0 |                220 / 267 |                150 / 217 |
| Abrir Reprodução                |        6 | 391 | 461 |  461 |       0,0% |      0 |                869 / 953 |                192 / 275 |
| Mudar o interruptor             |       36 | 190 | 208 |    — |       0,0% |      1 |                190 / 208 |                   83 / — |
| Voltar                          |       18 | 125 | 747 |  747 |      16,7% |      0 |                125 / 747 |                125 / 600 |
| Abrir Este aparelho             |       12 | 186 | 268 |  268 |       0,0% |      0 |                221 / 318 |                125 / 217 |

| Quadros (aproximação) | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| --------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Abrir Ajustes         |     138 |   8,4 |                   66,7 | fora            | fora             |
| Abrir Reprodução      |     272 |  12,4 |                   89,4 | fora            | fora             |
| Mudar o interruptor   |     145 |  14,7 |                   40,2 | fora            | fora             |
| Voltar                |     617 |   9,3 |                   68,8 | fora            | fora             |
| Abrir Este aparelho   |     434 |   8,6 |                   44,8 | fora            | fora             |
| Todas                 |    1606 |  10,0 |                   73,1 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 59 ms (p50) e 151 ms (p95) gravando, 55 e 64 ms sem gravar.
CPU do JS por ação, p50: Abrir Reprodução 232 ms, Mudar o interruptor 131 ms, Voltar 89 ms, Abrir Este aparelho 144 ms.

- **O app saiu sozinho da página duas vezes.** Em 2 de 8 rodadas, logo depois da primeira mudança do interruptor, ele deixou Reprodução e voltou a Ajustes. Na primeira vez mostrou "Alteração não confirmada. Abra o perfil de novo para conferir". A segunda foi na rodada sem vídeo, sem imagem do aviso. Nas duas, o valor novo não foi salvo. A causa não foi isolada.
- **Voltar de Reprodução é lento.** As 6 voltas levaram entre 437 e 747 ms. As 12 voltas de Este aparelho levaram entre 92 e 178 ms.
- **O valor persiste.** Nas três rodadas da tabela, o interruptor mostrou ao reabrir a página o valor deixado antes.
- **Três rodadas com vídeo e nenhuma completa sem.** A rodada sem vídeo parou na segunda saída sozinha, com três ações medidas. Depois das medições, o interruptor voltou ao valor de antes.
- **O que faltou:** atrasar ou derrubar o salvamento de propósito.

## Player (#4445)

**Reproduzir responde em 39 ms e pausar, em 96 ms, mas esconder os controles leva 160 ms e pular 10 s, 121 ms (medianas).** Das 93 ações, 38 responderam em até 100 ms. Nenhuma falhou.

| Ação                            | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| ------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada |        3 |  93 |  96 |   96 |     100,0% |      0 |                        — |                        — |
| Pausar                          |       18 |  96 | 106 |  106 |      77,8% |      0 |                 96 / 106 |                  50 / 67 |
| Reproduzir                      |       15 |  39 |  64 |   64 |     100,0% |      0 |                    — / — |                  39 / 55 |
| Esconder os controles           |       15 | 160 | 191 |  191 |       0,0% |      0 |                160 / 191 |                  25 / 41 |
| Mostrar os controles            |       15 |  91 | 126 |  126 |      60,0% |      0 |               938 / 1002 |                 88 / 119 |
| Pular 10 s                      |       30 | 121 | 458 |  464 |       0,0% |      0 |               525 / 1206 |                 50 / 422 |

| Quadros (aproximação) | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| --------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Pausar                |     145 |  17,9 |                   33,9 | fora            | fora             |
| Reproduzir            |     130 |  18,2 |                   28,7 | fora            | fora             |
| Esconder os controles |     196 |   9,9 |                   45,0 | fora            | fora             |
| Mostrar os controles  |     233 |  11,6 |                   53,3 | fora            | fora             |
| Pular 10 s            |     363 |  17,6 |                   25,8 | fora            | fora             |
| Todas                 |    1067 |  15,0 |                   45,0 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 38 ms (p50) e 118 ms (p95) gravando, 38 e 477 ms sem gravar.

- **O que conta como resposta.** Em pausar, é o ícone trocado. Em reproduzir e em pular, a primeira mudança no botão ou na barra. Em esconder, o fim do esmaecimento dos controles. A CPU do JavaScript é zero porque o player é nativo.
- **Pular foi mais lento em uma rodada.** Em 8 dos 10 pulos dela a resposta levou de 403 a 464 ms. Nos outros 22, de 101 a 170 ms. A causa não foi isolada. O quadro novo do filme fica pronto em 525 ms (p50) e 1206 ms (p95).
- **Um comando ficou de fora.** O primeiro toque de cada rodada mostra os controles por cima do filme em movimento, e a primeira mudança pode ser do próprio filme.
- **Fonte:** um filme em 1080p que esta build, sem o motor de torrent, conseguiu tocar, com o som do aparelho mudo.
- **O que faltou:** o tempo até o filme começar, travadas por falta de dados e a cadência do vídeo.

### A barra depois do pulo (#5053)

No Redmi, o botão pulava 10 s, mas a barra esperava a próxima atualização periódica, até 500 ms. Agora ela lê a posição logo depois do comando, como permite o [contrato do Player do Media3](https://developer.android.com/reference/androidx/media3/common/Player). Nas duas comparações, a mediana caiu de 235 para 23 ms e de 335 para 24 ms.

O devq 11 alternou A/B/A/B no mesmo aparelho, com pacotes isolados, clipe sintético local e sem conta. A é a base f298bc5d9 e B inclui a correção do PR #5175. O relógio vai do envio do toque dentro do app ao fim do primeiro quadro que desenha a resposta (FrameMetrics). A rota reproduz os comandos dentro do player e dispensa a gravação. Ficam de fora o toque físico e a apresentação no painel. Compare só A com B. A mediana usa a média dos dois valores centrais quando há um número par de amostras.

| Comando    | Amostras por versão | A, mediana / pior (ms) | B, mediana / pior (ms) | Até 100 ms, A → B |
| ---------- | ------------------: | ---------------------: | ---------------------: | ----------------: |
| Pular 10 s |                  40 |              287 / 510 |                24 / 33 |            7 → 40 |
| Pausar     |                  20 |                23 / 31 |                25 / 37 |           20 → 20 |
| Reproduzir |                  20 |                26 / 36 |                24 / 29 |           20 → 20 |
| Mostrar    |                  20 |               44 / 136 |               45 / 118 |           18 → 19 |
| Esconder   |                  20 |                21 / 78 |                21 / 66 |           20 → 20 |

Na reprodução normal, 119 de 120 comandos da versão B responderam em até 100 ms. Esconder tira os controles de uma vez. O esmaecimento no código é o dos dois toques na lateral. Na etapa adicional com a entrega do arquivo suspensa, o player ainda esperava dados em 8 comandos de mostrar e 7 de pausar por versão. Todos responderam em até 100 ms. Na segunda rodada de cada versão houve um pulo sem player e uma ocultação sem resposta observável nessa etapa.

O custo médio dos quadros da execução inteira e a média do 1% mais lento ficaram em 10,9 e 32,0 ms em A e 11,0 e 33,5 ms em B. Ambos seguem acima das metas. A medição não separa o início, as interrupções da reprodução nem a cadência do vídeo.
