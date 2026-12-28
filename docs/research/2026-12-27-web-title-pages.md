# Finder na web: páginas de título e abas ([#4437](https://github.com/YgorPerez/filmes/issues/4437))

**No computador, trocar de aba cabe em 100 ms. Abrir um título não cabe em nenhum dos dois perfis, e no celular emulado nada cabe.** Abrir o primeiro filme leva 168 ms com o mouse, 128 com o teclado e 444 no celular (medianas). Uma aba leva perto de 81 ms com o mouse, 26 com o teclado e 113 no celular. Um caso falha sempre no mouse e no toque: quem aperta duas abas seguidas com a página no topo erra a segunda, porque a barra de abas sobe com a primeira.

Este documento só mede. Nada do site mudou. Os consertos ficam em [#4754](https://github.com/YgorPerez/filmes/issues/4754).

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

## O que falta

- Todas as linhas abertas e parciais acima, em [#4754](https://github.com/YgorPerez/filmes/issues/4754). O Voltar entre as abas do site está em [#4693](https://github.com/YgorPerez/filmes/issues/4693).
- O Voltar com o cache do navegador ligado.
- Aparelho físico, GPU e cadência exibida. Nada aqui os mede.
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
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_TITLE_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.
