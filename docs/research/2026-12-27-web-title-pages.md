# Finder na web: páginas de título e abas ([#4437](https://github.com/YgorPerez/filmes/issues/4437))

**No computador, trocar de aba cabe em 100 ms. Abrir um título não cabe em nenhum dos dois perfis, e no celular emulado nada cabe.** Abrir o primeiro filme leva 168 ms com o mouse, 128 com o teclado e 444 no celular (medianas). Uma aba leva perto de 81 ms com o mouse, 26 com o teclado e 113 no celular. Um caso falha sempre no mouse e no toque: quem aperta duas abas seguidas com a página no topo erra a segunda, porque a barra de abas sobe com a primeira.

O [#4437](https://github.com/YgorPerez/filmes/issues/4437) só mediu. Os consertos do [#4754](https://github.com/YgorPerez/filmes/issues/4754) estão em "O que o #4754 mudou", com uma medida própria de antes e depois.

## O que foi medido

A mesma Conta e os mesmos perfis do [#4426](2026-12-27-web-first-command.md): Ryzen 7 250, Chrome 159.0.8154.112 headless pelo Playwright, saída virtual sem tela física. O build é o de produção de `81d99c8c7`, já com as mudanças do [#4431](2026-12-27-web-menu-transitions.md), com gzip como no Nginx. O contexto do Chrome é novo a cada abertura, sem cache e sem service worker.

| Perfil                                      | Janela           | Rede e CPU                               | Entrada         |
| ------------------------------------------- | ---------------- | ---------------------------------------- | --------------- |
| Computador                                  | 1280 × 720, 1x   | 40 ms, 10 Mbps, CPU sem redução          | mouse e teclado |
| Celular **emulado** (Pixel 7 do Playwright) | 412 × 839, 2,625 | 150 ms, 1,6 Mbps, CPU 4 vezes mais lenta | toque           |

O celular emulado não prova o que um aparelho físico faz. O teclado não se aplica a ele, e o toque não se aplica ao computador.

O filme e a série são da fixture, completados com 10 pessoas no elenco e 30 títulos parecidos, dos quais a página mostra 24 de início. As imagens são servidas na máquina sob o nome do TMDB, uma por título.

Cada abertura faz o mesmo caminho:

1. Do Início, abre o filme pelo cartão. Percorre as abas Sobre, Elenco e Parecidos, com a barra já no topo da janela.
2. Muda de ideia três vezes: aperta uma aba e outra 10, 40 ou 100 ms depois de soltar a primeira.
3. Volta ao cartão e faz o mesmo com a série, que tem também Episódios.
4. Abre os dois de novo e muda de ideia enquanto os Parecidos carregam.
5. Abre o filme pelo endereço e, com a página no topo, aperta Elenco e logo Parecidos.

**Início do tempo:** o evento `pointerdown` ou `keydown` do último comando. Mouse e toque ficam 50 ms abaixados, e esses 50 ms estão nos números. O Voltar conta da chamada ao histórico, porque o Chrome headless não tem o botão.

**Resposta certa:**

- abrir: o endereço e o nome do título pedido estão à vista;
- aba: só a aba pedida tem a marca, e no fim a parte dela está à vista com tudo o que lista;
- voltar: o cartão aberto está na janela e no fim fica na altura em que estava, com até 1 px de diferença.

Um comando que termina errado conta como falha. Foram 10 aberturas por entrada, em cinco rodadas que alternaram os perfis: 960 comandos. Nenhuma amostra saiu da conta.

## Resposta ao comando

Tempos em ms. "Falhas" são os comandos sem a resposta certa.

| Perfil e entrada    | Comando                             | Até 100  | Falhas | p50 / p95 / pior | Maior tempo sem quadro | Meta     |
| ------------------- | ----------------------------------- | -------- | -----: | ---------------- | ---------------------: | -------- |
| Computador, mouse   | abrir o filme, o primeiro comando   | 0 de 10  |      0 | 168 / 249 / 249  |                    142 | aberta   |
| Computador, mouse   | abrir a série, primeira vez         | 0 de 10  |      0 | 137 / 168 / 168  |                     70 | aberta   |
| Computador, mouse   | abrir o filme de novo               | 0 de 10  |      0 | 145 / 184 / 184  |                     80 | aberta   |
| Computador, mouse   | abrir a série de novo               | 0 de 10  |      0 | 144 / 195 / 195  |                     87 | aberta   |
| Computador, mouse   | aba nova, Sobre ou Elenco           | 60 de 60 |      0 | 81 / 82 / 96     |                     30 | cumprida |
| Computador, mouse   | Parecidos, primeira vez             | 19 de 20 |      0 | 82 / 97 / 114    |                     46 | cumprida |
| Computador, mouse   | aba já vista                        | 70 de 70 |      0 | 81 / 82 / 89     |                     28 | cumprida |
| Computador, mouse   | mudar de ideia                      | 60 de 60 |      0 | 81 / 82 / 95     |                     24 | cumprida |
| Computador, mouse   | mudar de ideia, Parecidos a caminho | 20 de 20 |      0 | 81 / 89 / 91     |                     45 | cumprida |
| Computador, mouse   | duas abas com a página no topo      | 0 de 10  |     10 | —                |                     33 | aberta   |
| Computador, mouse   | voltar ao cartão                    | 32 de 40 |      0 | 93 / 151 / 217   |                    104 | parcial  |
| Computador, teclado | abrir o filme, o primeiro comando   | 0 de 10  |      0 | 128 / 196 / 196  |                    139 | aberta   |
| Computador, teclado | abrir a série, primeira vez         | 7 de 10  |      0 | 87 / 140 / 140   |                     86 | parcial  |
| Computador, teclado | abrir o filme de novo               | 6 de 10  |      0 | 88 / 189 / 189   |                    126 | parcial  |
| Computador, teclado | abrir a série de novo               | 7 de 10  |      0 | 87 / 156 / 156   |                    103 | parcial  |
| Computador, teclado | aba nova, Sobre ou Elenco           | 60 de 60 |      0 | 26 / 34 / 35     |                     35 | cumprida |
| Computador, teclado | Parecidos, primeira vez             | 20 de 20 |      0 | 28 / 54 / 63     |                     56 | cumprida |
| Computador, teclado | aba já vista                        | 70 de 70 |      0 | 25 / 33 / 33     |                     33 | cumprida |
| Computador, teclado | mudar de ideia                      | 60 de 60 |      0 | 25 / 33 / 35     |                     34 | cumprida |
| Computador, teclado | mudar de ideia, Parecidos a caminho | 20 de 20 |      0 | 29 / 32 / 37     |                     44 | cumprida |
| Computador, teclado | duas abas com a página no topo      | 10 de 10 |      0 | 26 / 40 / 40     |                     41 | cumprida |
| Computador, teclado | voltar ao cartão                    | 26 de 40 |      0 | 95 / 159 / 193   |                    117 | parcial  |
| Celular, toque      | abrir o filme, o primeiro comando   | 0 de 10  |      0 | 444 / 676 / 676  |                    402 | aberta   |
| Celular, toque      | abrir a série, primeira vez         | 0 de 10  |      0 | 369 / 601 / 601  |                    318 | aberta   |
| Celular, toque      | abrir o filme de novo               | 0 de 10  |      0 | 375 / 474 / 474  |                    227 | aberta   |
| Celular, toque      | abrir a série de novo               | 0 de 10  |      0 | 379 / 444 / 444  |                    194 | aberta   |
| Celular, toque      | aba nova, Sobre ou Elenco           | 0 de 60  |      0 | 113 / 137 / 176  |                     58 | aberta   |
| Celular, toque      | Parecidos, primeira vez             | 0 de 20  |      0 | 166 / 261 / 330  |                    208 | aberta   |
| Celular, toque      | aba já vista                        | 0 de 70  |      0 | 110 / 162 / 222  |                     88 | aberta   |
| Celular, toque      | mudar de ideia                      | 0 de 60  |      0 | 114 / 145 / 211  |                    134 | aberta   |
| Celular, toque      | mudar de ideia, Parecidos a caminho | 0 de 20  |      0 | 129 / 138 / 147  |                    166 | aberta   |
| Celular, toque      | duas abas com a página no topo      | 0 de 10  |     10 | —                |                     57 | aberta   |
| Celular, toque      | voltar ao cartão                    | 0 de 40  |      0 | 332 / 438 / 514  |                    280 | aberta   |

Cada linha de abrir tem 10 amostras, então o p95 dela é o pior caso.

**A aba que foge.** Com a página no topo, a barra de abas está no meio da janela. A primeira aba a leva para o alto: de 613 para 64 px no computador e de 653 para 0 no celular. O segundo toque, dado 40 ms depois de soltar o primeiro e no lugar antigo, cai na lista do elenco, e fica aberta a primeira aba. O script mira antes de apertar e não corrige. Uma pessoa que visse a barra subir poderia corrigir, então isto vale para dois toques rápidos, não para qualquer troca.

**O Voltar é o pior caso.** O Playwright desliga o [cache de voltar e avançar](https://web.dev/articles/bfcache) do Chrome, que guarda a página inteira na memória. Aqui o Início é sempre carregado de novo. Se o cache valer numa visita real, ela volta mais rápido, e isso não foi medido.

## O conteúdo no lugar e as imagens

Medianas em ms (p95 entre parênteses), a partir do mesmo início. As imagens são todas as que estão na janela.

| Comando                   | Medida   | Computador, mouse | Computador, teclado | Celular, toque |
| ------------------------- | -------- | ----------------- | ------------------- | -------------- |
| abrir o filme, primeira   | no lugar | 168 (249)         | 128 (196)           | 444 (676)      |
| abrir o filme, primeira   | imagens  | 230 (277)         | 171 (243)           | 676 (926)      |
| abrir a série, primeira   | no lugar | 137 (168)         | 87 (140)            | 369 (601)      |
| abrir a série, primeira   | imagens  | 215 (237)         | 172 (233)           | 669 (815)      |
| aba nova, Sobre ou Elenco | no lugar | 81 (82)           | 26 (34)             | 113 (137)      |
| aba nova, Elenco          | imagens  | 248 (248)         | 192 (200)           | 864 (879)      |
| Parecidos, primeira vez   | no lugar | 448 (463)         | 396 (453)           | 868 (1.536)    |
| Parecidos, primeira vez   | imagens  | 448 (463)         | 396 (453)           | 1.724 (1.779)  |
| aba já vista              | imagens  | 81 (82)           | 25 (33)             | 110 (162)      |
| voltar ao cartão          | no lugar | 93 (151)          | 95 (159)            | 332 (462)      |
| voltar ao cartão          | imagens  | 299 (319)         | 302 (343)           | 1.604 (2.271)  |

Os Parecidos só contam como no lugar quando os filtros chegam. Os títulos aparecem antes deles, junto com a aba. A aba Parecidos também vem depois da página: numa abertura que não é a primeira, leva perto de 185 a 265 ms no computador e de 750 a 855 no celular (medianas).

Fora do caso da aba que foge, os 940 comandos terminaram na parte, no título ou no cartão certo. Nenhum mostrou a marca de uma aba sobre a parte de outra, desfez a resposta ou pôs a imagem de outro título. Dois testes do `title-pages.e2e.ts` guardam isso: seguram a resposta dos Parecidos, apertam quatro abas e só então a soltam. Eles passaram já na primeira vez, porque o site não tinha esse defeito.

## Trabalho dos quadros

Seis aberturas por entrada, em três rodadas à parte com o trace do Chrome. O custo de um quadro é todo o tempo da thread principal desde o anterior, scripts e medidor inclusos, entre o comando e o conteúdo no lugar. O 1% é arredondado para cima. **É uma medida parcial:** composição, rasterização e GPU ficam de fora, o Chrome desenha por software e a cadência vem de uma saída virtual. Nenhuma das duas metas fica provada por ela, nem onde o número está dentro. Gravar o trace também encarece o quadro.

| Perfil e entrada    | Mudança         | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | --------------- | ------: | ----------------: | -------------------: |
| Computador, mouse   | abre uma aba    |     827 |              4,24 |       32 (9 quadros) |
| Computador, teclado | abre uma aba    |     544 |              5,96 |       33 (6 quadros) |
| Celular, toque      | abre uma aba    |   1.638 |              9,09 |      98 (17 quadros) |
| Computador, mouse   | abre um título  |     172 |              9,16 |       78 (2 quadros) |
| Computador, teclado | abre um título  |      97 |             12,82 |        64 (1 quadro) |
| Celular, toque      | abre um título  |     401 |             15,52 |      200 (5 quadros) |
| Computador, mouse   | volta ao Início |      99 |             13,00 |        75 (1 quadro) |
| Computador, teclado | volta ao Início |      93 |             12,96 |        69 (1 quadro) |
| Celular, toque      | volta ao Início |     291 |             17,87 |      182 (3 quadros) |

O fluxo quase não tem animação: a troca de aba e a de página são de uma vez. Os quadros são os da troca e os da espera pela rede, que baixam a média.

## Relógio, carga e incerteza

A página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms), e não diz quando a tela física mudaria. Ao abrir e ao voltar, o comando e a resposta estão em documentos diferentes, e o tempo vem da origem de cada um no mesmo relógio da máquina. O medidor custou perto de 0,4 ms por quadro no computador e 1,3 no celular.

**A máquina não estava livre.** As rodadas do [#4440](https://github.com/YgorPerez/filmes/issues/4440) correram ao mesmo tempo, de cerca de 00h13 em diante, e outras sessões também a usavam. Cada rodada esperou pela CPU abaixo de 25% de uso, até perto de dois minutos, e seguiu mesmo sem isso. A carga foi de 7,7 a 26,4, com mediana de 12,8, em 16 threads.

| Rodada    | Perfil     | Início e fim  | CPU antes / depois | Carga antes / depois |
| --------- | ---------- | ------------- | ------------------ | -------------------- |
| 1         | computador | 00h02 a 00h06 | 20% / 28%          | 16,4 / 12,9          |
| 1         | celular    | 00h06 a 00h08 | 24% / 52%          | 12,1 / 13,2          |
| 2         | celular    | 00h09 a 00h14 | 16% / 21%          | 14,1 / 13,0          |
| 2         | computador | 00h14 a 00h16 | 23% / 71%          | 12,0 / 26,5          |
| 3         | computador | 00h18 a 00h20 | 19% / 66%          | 18,4 / 18,0          |
| 3         | celular    | 00h22 a 00h24 | 26% / 18%          | 18,2 / 13,1          |
| 4         | celular    | 00h24 a 00h26 | 19% / 17%          | 14,6 / 11,3          |
| 4         | computador | 00h26 a 00h28 | 13% / 11%          | 10,5 / 10,3          |
| 5         | computador | 00h28 a 00h30 | 17% / 23%          | 11,4 / 13,0          |
| 5         | celular    | 00h32 a 00h36 | 20% / 30%          | 12,7 / 10,3          |
| 6 (trace) | celular    | 00h36 a 00h39 | 24% / 18%          | 11,0 / 10,4          |
| 6 (trace) | computador | 00h39 a 00h42 | 22% / 18%          | 9,8 / 14,5           |
| 7 (trace) | computador | 00h42 a 00h45 | 14% / 71%          | 13,6 / 19,7          |
| 7 (trace) | celular    | 00h47 a 00h50 | 47% / 47%          | 14,1 / 13,6          |
| 8 (trace) | celular    | 00h50 a 00h53 | 20% / 12%          | 14,2 / 10,9          |
| 8 (trace) | computador | 00h53 a 00h55 | 19% / 38%          | 12,2 / 11,4          |

Medianas de cada rodada sem trace, em ms:

| Perfil e entrada    | Abrir                       | Aba                         | Voltar                      |
| ------------------- | --------------------------- | --------------------------- | --------------------------- |
| Computador, mouse   | 145 / 164 / 157 / 146 / 165 | 81 / 81 / 81 / 81 / 81      | 91 / 91 / 92 / 98 / 96      |
| Computador, teclado | 90 / 145 / 104 / 86 / 86    | 26 / 29 / 28 / 25 / 25      | 87 / 141 / 105 / 93 / 91    |
| Celular, toque      | 394 / 415 / 396 / 381 / 366 | 116 / 117 / 121 / 114 / 114 | 355 / 331 / 355 / 329 / 313 |

A carga decide as linhas parciais: abrir pelo teclado e voltar no computador cruzam os 100 ms conforme a rodada, e a pior foi a segunda, a mais carregada. Essas linhas pedem outra medição numa máquina livre. As abas quase não mudaram entre as rodadas. As linhas abertas passam da meta em todas.

## Pistas, sem teste

- **Abrir e voltar trocam de documento.** Nada responde ao toque no cartão enquanto a página nova está a caminho.
- **A aba que foge:** a primeira aba leva a página até a parte dela. Quando a barra já está no topo, isso não acontece.
- **A marca da aba espera o clique e a parte inteira.** O `choose` de `frontend/src/ui/title-tabs.ts` desenha tudo de uma vez (`flushSync`). Os 50 ms do dedo na tela não são usados. A barra principal já se marca no `pointerdown` (#4431).
- **Parecidos:** os filtros e a lista longa chegam por `lazy` dentro de um `Suspense` (`frontend/src/ui/film-similar.tsx`). O #4428 achou uma espera do `Suspense` de até 300 ms em outro lugar, e a diferença aqui é parecida.
- **O modelo [RAIL](https://web.dev/articles/rail)** pede um sinal em até 100 ms mesmo quando o trabalho demora mais.

## O que o #4754 mudou

Medido em 2026-12-28 em outra máquina, mais lenta (i5-4300U, 4 threads), com o Chrome da máquina e o cache de voltar e avançar ligado (`E2E_TITLE_BFCACHE=1`). Os números não se comparam com os de cima. Antes e depois rodaram alternados (A-B-B-A), 10 aberturas por entrada, um de cada vez. O celular emulado já tinha recusado o convite para instalar o app. Os tempos são p50 / p95 em ms.

| Perfil              | Comando                                      | Antes                | Depois            | Até 100 ms, antes e depois | Meta                |
| ------------------- | -------------------------------------------- | -------------------- | ----------------- | -------------------------- | ------------------- |
| Celular, toque      | marca da aba, primeira vez (Sobre ou Elenco) | 190 / 244            | 45 / 60           | 0 de 60, 59 de 59          | cumprida            |
| Celular, toque      | marca de Parecidos, primeira vez             | 449 / 496            | 44 / 52           | 0 de 20, 19 de 19          | cumprida            |
| Celular, toque      | marca da aba já vista                        | 179 / 308            | 44 / 67           | 0 de 70, 66 de 66          | cumprida            |
| Celular, toque      | mudar de ideia                               | 186 / 218            | 53 / 90           | 0 de 80, 76 de 77          | cumprida            |
| Computador, mouse   | marca da aba, todas as trocas                | 93 a 154 / 112 a 198 | 26 a 27 / 29 a 33 | 166 de 230, 230 de 230     | cumprida            |
| Celular e mouse     | duas abas com a página no topo               | errava 20 de 20      | 44 e 26 / 68 e 30 | 0 de 20, 20 de 20          | cumprida            |
| Celular, toque      | o cartão mostra o toque                      | 155 a 194            | 62 a 82           | —                          | sinal, não a página |
| Celular, toque      | **a página do título chega**                 | 965                  | 966               | 0 de 64, 0 de 64           | aberta              |
| Computador, mouse   | **a página do título chega**                 | 322 a 435            | 310 a 419         | 0 de 40, 0 de 40           | aberta              |
| Computador, teclado | **a página do título chega**                 | 233 a 337            | 253 a 375         | 0 de 40, 0 de 40           | aberta              |
| Computador, mouse   | voltar ao cartão                             | 141 / 220            | 145 / 169         | 0 de 40, 0 de 40           | aberta              |
| Computador, teclado | voltar ao cartão                             | 140 / 210            | 139 / 226         | 0 de 40, 0 de 40           | aberta              |
| Celular, toque      | voltar ao cartão                             | 671 / 935            | 692 / 931         | 0 de 64, 0 de 64           | sem prova           |

As linhas da marca dizem quando a aba pedida leva a marca. A parte dela chega no mesmo tempo de antes: 193 ms no celular (190 antes) e 95 no mouse. **O sinal do toque não acelera nada: a página do título continua a levar perto de 1 segundo no celular.** A abertura no celular foi medida de novo, com 64 por versão, porque a primeira comparação, com 10, parecia mais lenta; a diferença não se repetiu. Uma abertura do "depois" no celular ficou sem quadros porque o medidor parou, e os 10 comandos dela saíram da conta. O medidor foi corrigido.

- **O cartão responde.** Ele encolhe no toque e escurece até a página chegar. Antes, no celular emulado, só encolhia perto de soltar.
- **A marca da aba vem no `pointerdown`.**
- **A aba que foge.** O código que leva a pessoa à seção de um link rodava também na primeira aba que ela abria. Agora só roda quando o link traz a seção.

**Testado e deixado de fora:**

- **Abrir os cartões do Início pelo router.** O primeiro título no celular foi de 0,8 para 4,3 s, nas duas vezes, porque o código da página (1,5 MB sem compressão) precisa chegar antes. Voltar não ficou mais rápido.
- **Os filtros dos Parecidos sem a espera do `Suspense`** (`startTransition`). No computador vinham perto de 100 ms antes, mas no celular 6 de 19 passaram de 2,4 s, contra nenhuma de 20.

**Voltar com o cache do navegador.** O Chrome guarda o Início apesar do `no-store`: 80 de 80 no computador, em cada versão. No celular ele também guarda quase sempre, menos quando o convite do app ainda não foi respondido: o convite pergunta pelo APK (`HEAD`, também com `no-store`), e isso impede o cache. O tempo no celular emulado não prova nada sobre um aparelho. O trace não mostra script do site depois da volta, só o estilo e o layout da página inteira refeitos duas ou três vezes a pedido do navegador, provavelmente pela emulação.

## O que o Redmi mostrou no #4930

Em 28/12/2026, no Redmi Note 11 Pro com Chrome 159.0.8154.112, **o cartão voltou ao lugar em até 95 ms nas 16 voltas**. O Chrome restaurou o Início do cache em todas. Abrir o título e esperar os filtros de Parecidos continuou acima de 100 ms em todas as tentativas.

O pedido 31 do devq usou o build de produção de `fdc4cd036`, a mesma fixture, gzip, uma aba nova e o convite de instalação já recusado. O keeper ligou o Chrome ao servidor local por USB. Só o servidor da fixture respondia. Imagens externas e service worker ficaram bloqueados. A tela adormeceu antes da primeira amostra e o keeper a reacendeu. A tentativa 28 parou antes da primeira medida e não entra na conta.

A cada rodada, um filme e uma série. O toque de 50 ms no cartão abre a página. Depois da hidratação, outro toque abre Parecidos. Com o botão Filtros e os 24 itens no lugar, `history.back()` volta ao mesmo cartão, a até 1 px da posição original. A sequência foi A-B-B-A duas vezes, sem reduzir a CPU. A é a conexão local e B limita a mesma conexão a 150 ms e 1,6 Mbps. A comparação isola o efeito da rede no mesmo código. O PC serviu outros testes durante a medição.

| Perfil e comando                      |   n | Primeiro (ms) | p50 / p95 (ms) | Máximo (ms) | Até 100 ms | Estado  |
| ------------------------------------- | --: | ------------: | -------------: | ----------: | ---------: | ------- |
| Redmi A, abrir                        |   8 |           529 |      320 / 529 |         529 |          0 | aberta  |
| Redmi B, abrir                        |   8 |           418 |      418 / 440 |         440 |          0 | aberta  |
| Redmi A, voltar                       |   8 |            94 |        79 / 95 |          95 |          8 | parcial |
| Redmi B, voltar                       |   8 |            90 |        87 / 95 |          95 |          8 | parcial |
| Redmi A, filtros de Parecidos         |   8 |           644 |      604 / 644 |         644 |          0 | aberta  |
| Redmi B, filtros de Parecidos         |   8 |           730 |      730 / 749 |         749 |          0 | aberta  |
| Computador, mouse, abrir              |   4 |           272 |      176 / 272 |         272 |          0 | aberta  |
| Computador, teclado, abrir            |   4 |           179 |      122 / 179 |         179 |          0 | aberta  |
| Computador, mouse, voltar             |   4 |            43 |        35 / 44 |          44 |          4 | parcial |
| Computador, teclado, voltar           |   4 |            53 |        38 / 53 |          53 |          4 | parcial |
| Celular emulado, abrir                |   4 |           621 |      502 / 621 |         621 |          0 | aberta  |
| Celular emulado, voltar               |   4 |           196 |      208 / 409 |         409 |          0 | aberta  |
| Celular emulado, filtros de Parecidos |   2 |          1612 |     851 / 1612 |        1612 |          0 | aberta  |

Todos os comandos terminaram no lugar certo. Com tão poucas amostras o p95 é o máximo. No computador e na emulação, uma execução do roteiro acima por entrada com os pôsteres da fixture e o cache de voltar ligado. As voltas cumpriram o tempo nesta amostra do computador e do Redmi. Ficam parciais pelo tamanho da amostra, pela falta das imagens no Redmi e pelos resultados anteriores no computador. O custo médio e o do pior 1% dos quadros, a cadência exibida e a pior pausa física seguem em aberto em todas as linhas.

**Entre a marca da aba e o painel.** Nos 16 toques em Parecidos, houve leituras em que a aba já estava marcada e o medidor ainda não detectava o painel correspondente na janela. Foram 4 a 6 dessas leituras (`stale`) por comando no perfil A e 5 a 6 no B. A marca se manteve e os 16 comandos terminaram com os filtros e os 24 itens no lugar. O contador registra o desencontro no DOM, inclusive quando nenhum painel é detectado. Ele não diz se a pessoa viu o painel anterior nem por quanto tempo. Os 604 e 730 ms da tabela medem do toque até o conteúdo completo.

### Onde o tempo passou

No Redmi B, a mediana do início da navegação foi **108 ms** desde o toque. O primeiro byte chegou aos **290 ms**, o último aos **358 ms** e o nome correto apareceu no medidor aos **418 ms**. A primeira pintura com conteúdo registrada pelo Chrome veio aos **501 ms**. O medidor lê o DOM entre quadros e pode ver o título antes da pintura. Não dá para afirmar que a tela já o exibia aos 418 ms.

A espera entre começar a navegação e receber o primeiro byte passou de 78 para 181 ms e a transferência do HTML de 14 para 68 ms (medianas de cada intervalo). Os dois recursos que bloqueavam a pintura vieram do cache. A rede mais lenta atrasou a abertura nos dois blocos, de 320 para 418 ms e de 315 para 414 ms. Mesmo na conexão local a primeira pintura demorou 404 ms. Só reduzir o HTML, de 13 a 14 kB comprimido, deixaria em aberto a espera até começar a navegação e a pintura depois da resposta.

**Tentativa descartada.** No Chrome headless com toque, janela de 390 × 844, CPU normal e rede B, antecipei o import do módulo dos filtros depois da hidratação do título. Em A-B-B-A, com filme e série por rodada, as medianas por rodada foram 595, 601, 593 e 598 ms. O pior tempo com a antecipação foi 892 ms, contra 846 ms sem ela. Sem ganho repetido, o site ficou como estava.

O relatório agora dá os tempos cumulativos da navegação a partir do comando e o tamanho do HTML. Cada mediana traz entre parênteses o número de valores disponíveis para aquela medida. Sem valores, a célula mostra `— (0)`. Na volta, o maior intervalo entre amostras começa na chamada ao histórico. Antes, o medidor contava os segundos passados lendo o título como uma pausa do Início restaurado.

## O que falta

- Todas as linhas abertas e parciais acima, em [#4754](https://github.com/YgorPerez/filmes/issues/4754). O Voltar entre as abas do site está em [#4693](https://github.com/YgorPerez/filmes/issues/4693).
- Repetir no celular físico com os pôsteres e medir a apresentação dos quadros.
- Custo da GPU e cadência exibida.
- A ficha de um título sobre a busca, medida no [#4434](2026-12-27-web-search.md).

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=title-pages.e2e.ts E2E_TITLE_OUT=/tmp/title-pages.jsonl
E2E_TITLE_LAUNCHES=2 pnpm exec playwright test --workers=1 -g "the time of"
node scripts/title-report.ts /tmp/title-pages.jsonl
```

- `E2E_TITLE_TRACE=1` grava o trace, para o trabalho dos quadros. Os tempos vêm só das aberturas sem ele.
- `E2E_TITLE_ROUND` dá o número da rodada, para a tabela da carga.
- `E2E_TITLE_BFCACHE=1` liga o cache de voltar e avançar, que o Playwright desliga.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_TITLE_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.
