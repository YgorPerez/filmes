# Finder na web: configurações, player, perfil e votação ([#4443](https://github.com/YgorPerez/filmes/issues/4443), [#4446](https://github.com/YgorPerez/filmes/issues/4446), [#4449](https://github.com/YgorPerez/filmes/issues/4449), [#4452](https://github.com/YgorPerez/filmes/issues/4452))

Este documento só mede. Nada do site mudou. Cada meta que falta tem um ticket próprio, citado na seção do fluxo.

**A máquina destas medidas é lenta demais para condenar o perfil do celular.** O Lighthouse pede um índice de velocidade de 1.000 ou mais antes de reduzir a CPU, e ela dá entre 700 e 760. Com a CPU dividida por 4, o celular emulado aqui é mais lento que o do Lighthouse. Os números do celular mostram onde o tempo vai, sem dizer se um aparelho passa da meta. No computador, uma meta cumprida aqui vale, e uma perdida por pouco precisa de outra máquina. Também não compare estes números com os das outras medidas do [#4418](https://github.com/YgorPerez/filmes/issues/4418), feitas num Ryzen 7 250.

## O que foi medido

Intel i5-4300U (2 núcleos, 4 threads, 1,9 GHz), 15,5 GB de RAM, Windows 11 Pro 26200, Chrome 159.0.8154.113 headless pelo Playwright 1.64, Node 26.7, saída virtual sem tela física. O build é o de produção de `88a8f9ed0`, com gzip como no Nginx, contra o servidor local do e2e e a fixture dele. Cada título tem um pôster próprio, servido na máquina. O contexto do Chrome é novo a cada abertura, sem cache e sem service worker.

| Perfil                                      | Janela           | Rede e CPU                               | Entrada         |
| ------------------------------------------- | ---------------- | ---------------------------------------- | --------------- |
| Computador                                  | 1280 × 720, 1x   | 40 ms, 10 Mbps, CPU sem redução          | mouse e teclado |
| Celular **emulado** (Pixel 7 do Playwright) | 412 × 839, 2,625 | 150 ms, 1,6 Mbps, CPU 4 vezes mais lenta | toque           |

O teclado físico não se aplica ao celular, nem o toque ao computador.

São 10 aberturas por entrada, em três rodadas (4, 3 e 3) que alternaram os perfis. Outras 3 por entrada gravaram o trace e só servem para o trabalho dos quadros. Uma rodada roda por vez, sem outro trabalho de agente na máquina. Nenhuma amostra saiu da conta.

**Início do tempo:** o evento `pointerdown` ou `keydown`, salvo onde a seção diz outro. Mouse, toque e tecla ficam 50 ms abaixados, e esses 50 ms estão nos números.

**Relógio e incerteza:** a página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms) e não diz quando a tela física mudaria. Uma amostra é **ambígua** quando os 100 ms caem entre a última leitura sem a resposta e a primeira com ela. Ela conta como atrasada.

**Meta:** cumprida com 95% das amostras em até 100 ms, parcial com alguma dentro, aberta com nenhuma.

**Trabalho dos quadros:** é todo o tempo da thread principal desde o quadro anterior, scripts e medidor inclusos. É uma medida parcial: composição, rasterização e GPU ficam de fora, e o Chrome desenha por software. Ela não prova nenhuma das duas metas de cadência, nem onde o número está dentro. O trace também encarece o quadro.

## Configurações ([#4443](https://github.com/YgorPerez/filmes/issues/4443))

**No computador, um ajuste aparece em cerca de 110 ms, logo acima da meta. A confirmação de que salvou vem 330 ms depois do toque.** Todo ajuste salvo foi achado ao reabrir a página, e cada abertura devolveu os valores do começo. O que falta está em [#4814](https://github.com/YgorPerez/filmes/issues/4814).

Numa Conta de teste, cada abertura começa em Reprodução. Liga ou desliga "Reproduzir o próximo episódio" e "Pular aberturas", sai para Ajustes, reabre Reprodução e desfaz os dois ajustes com 120 ms entre eles. Pelo teclado, também muda a qualidade com as setas. A lista da qualidade é do sistema e o Chrome headless não a desenha: com mouse e toque, não se aplica.

**Resposta certa:**

- ligar ou desligar: a caixa mudou de estado e de cor;
- qualidade: o campo mostra o novo valor;
- sair e reabrir: a página diz que está carregando ou já é a outra;
- resultado completo: a página diz "Preferências salvas.", ou a página pedida está inteira. Ao reabrir, os dois ajustes são os que ela escolheu.

| Perfil e entrada    | Comando               | Amostras | Até 100   | Ambíguas | p50 / p95 / pior | Sem resposta | Maior tempo sem quadro | Meta     |
| ------------------- | --------------------- | -------: | --------- | -------: | ---------------- | -----------: | ---------------------: | -------- |
| Computador, mouse   | ligar ou desligar     |       20 | 2 (10%)   |       13 | 112 / 127 / 128  |            0 |                     36 | parcial  |
| Computador, mouse   | dois ajustes seguidos |       20 | 8 (40%)   |       12 | 109 / 113 / 113  |            0 |                     23 | parcial  |
| Computador, mouse   | sair para Ajustes     |       10 | 0 (0%)    |        0 | 159 / 170 / 170  |            0 |                     44 | aberta   |
| Computador, mouse   | reabrir Reprodução    |       10 | 0 (0%)    |        0 | 117 / 124 / 124  |            0 |                     56 | aberta   |
| Computador, teclado | ligar ou desligar     |       20 | 8 (40%)   |        4 | 107 / 127 / 147  |            0 |                     33 | parcial  |
| Computador, teclado | dois ajustes seguidos |       20 | 7 (35%)   |       13 | 104 / 109 / 113  |            0 |                     34 | parcial  |
| Computador, teclado | qualidade (setas)     |       20 | 20 (100%) |        0 | 26 / 32 / 32     |            0 |                     33 | cumprida |
| Computador, teclado | sair para Ajustes     |       10 | 0 (0%)    |        0 | 136 / 145 / 145  |            0 |                     46 | aberta   |
| Computador, teclado | reabrir Reprodução    |       10 | 10 (100%) |        0 | 50 / 60 / 60     |            0 |                     35 | cumprida |
| Celular, toque      | ligar ou desligar     |       20 | 0 (0%)    |        0 | 196 / 266 / 279  |            0 |                    134 | aberta   |
| Celular, toque      | dois ajustes seguidos |       20 | 0 (0%)    |        0 | 180 / 188 / 192  |            0 |                     70 | aberta   |
| Celular, toque      | sair para Ajustes     |       10 | 0 (0%)    |        0 | 424 / 468 / 468  |            0 |                    153 | aberta   |
| Celular, toque      | reabrir Reprodução    |       10 | 0 (0%)    |        0 | 320 / 370 / 370  |            0 |                    218 | aberta   |

O primeiro comando de cada abertura é ligar ou desligar: 123 / 128 / 128 ms com o mouse, 117 / 147 / 147 pelo teclado e 248 / 279 / 279 no celular, 0 de 10 dentro da meta em cada um. Não houve resposta errada.

### Até salvar

| Perfil e entrada    | Comando               | Resultado completo    | Nunca |
| ------------------- | --------------------- | --------------------- | ----: |
| Computador, mouse   | ligar ou desligar     | 329 / 361 / 377       |     0 |
| Computador, mouse   | dois ajustes seguidos | 371 / 629 / 641       |     0 |
| Computador, mouse   | sair para Ajustes     | 159 / 170 / 170       |     0 |
| Computador, mouse   | reabrir Reprodução    | 117 / 124 / 124       |     0 |
| Computador, teclado | ligar ou desligar     | 339 / 383 / 405       |     0 |
| Computador, teclado | dois ajustes seguidos | 363 / 565 / 593       |     0 |
| Computador, teclado | qualidade (setas)     | 248 / 267 / 273       |     0 |
| Computador, teclado | sair para Ajustes     | 136 / 145 / 145       |     0 |
| Computador, teclado | reabrir Reprodução    | 50 / 60 / 60          |     0 |
| Celular, toque      | ligar ou desligar     | 820 / 960 / 974       |     0 |
| Celular, toque      | dois ajustes seguidos | 1.088 / 1.457 / 1.459 |     0 |
| Celular, toque      | sair para Ajustes     | 695 / 747 / 747       |     0 |
| Celular, toque      | reabrir Reprodução    | 320 / 370 / 370       |     0 |

O pedido de salvar sai em 77 ms com o mouse, 69 pelo teclado e 139 no celular, e a resposta chega em 150, 147 e 330 (medianas). O resto da espera é da página.

O teste "a save that takes long shows it, and the last of three quick changes is the one kept" segura o salvamento: a caixa muda na hora, a página diz "Salvando…", e a última de três mudanças é a que fica. A recuperação de uma falha já tinha teste, em `e2e/audio-profile.e2e.ts`: sem rede, a página oferece "Tentar novamente" e salva.

### Página pronta

Primeira pintura e página utilizável, p50 / p95 / pior em ms: mouse 480 / 572 / 572 e 1.776 / 2.087 / 2.087, teclado 448 / 508 / 508 e 1.564 / 1.901 / 1.901, celular 1.036 / 1.504 / 1.504 e 7.061 / 7.389 / 7.389. A página não tem pôster.

### Quadros

| Perfil e entrada    | Trecho                  | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ----------------------- | ------: | ----------------: | -------------------: |
| Computador, mouse   | algo se move            |      90 |              6,77 |        58 (1 quadro) |
| Computador, mouse   | do comando ao resultado |     268 |              5,53 |       55 (3 quadros) |
| Computador, teclado | algo se move            |      90 |              6,79 |        57 (1 quadro) |
| Computador, teclado | do comando ao resultado |     333 |              5,15 |       49 (4 quadros) |
| Celular, toque      | algo se move            |     106 |             18,23 |      252 (2 quadros) |
| Celular, toque      | do comando ao resultado |     648 |             11,32 |      170 (7 quadros) |

O que se move é a cor das caixas.

### Carga

| Rodada | Perfil     | Aberturas | Índice de velocidade | CPU antes / depois, na mediana |
| ------ | ---------- | --------: | -------------------: | ------------------------------ |
| 1      | computador |         8 |                  709 | 33% / 42%                      |
| 1      | celular    |         4 |                  709 | 83% / 38%                      |
| 2      | computador |         6 |                  736 | 83% / 73%                      |
| 2      | celular    |         3 |                  726 | 29% / 28%                      |
| 3      | computador |         6 |                  724 | 34% / 85%                      |
| 3      | celular    |         3 |                  716 | 13% / 72%                      |

A CPU é a de um instante antes e depois de cada abertura, com o próprio Chrome dentro. O medidor custou no máximo 0,28 ms por quadro no computador e 1,11 no celular. A mediana de ligar ou desligar com o mouse foi de 111 a 118 ms conforme a rodada.

### Pistas, sem teste

- **"Preferências salvas."** aparece cerca de 180 ms depois da resposta do servidor no computador e 490 no celular. O salvamento espera `router.invalidate({ sync: true })`, que lê a página de novo.
- **A caixa** age ao soltar, e só isso são 50 ms. A qualidade, que é um campo nativo, muda em 26 ms.

## Player ([#4446](https://github.com/YgorPerez/filmes/issues/4446))

**No computador, os controles respondem dentro da meta ou a poucos milissegundos dela, também com o filme parado à espera da rede. Começar o filme é o que demora: 433 ms com o mouse e 374 pelo teclado até a primeira mudança na tela.** O que falta está em [#4827](https://github.com/YgorPerez/filmes/issues/4827).

O filme é um vídeo de teste de 131 s, sem conteúdo real. Os primeiros 57 s, mais ou menos, chegam de uma vez, e o resto chega mais devagar do que toca. Cada abertura:

1. Começa o filme na página do título e espera os controles sumirem.
2. Mostra os controles: com um movimento do mouse, uma tecla ou um toque na imagem.
3. Pausa, continua, avança 10 s duas vezes e volta 10 s.
4. No celular, esconde e mostra os controles com um toque na imagem.
5. Pula para 60% do filme, que ainda não chegou. Com o filme parado, pausa e continua.

No teclado são as teclas K, L, J e 6. O tempo de mostrar os controles com o mouse começa no primeiro `pointermove`.

**Resposta certa:**

- começar: o player está na tela;
- mostrar e esconder: a opacidade dos controles começou a mudar;
- pausar e continuar: o botão diz a ação contrária;
- avançar, voltar e pular: o relógio ou a barra mostra o novo lugar, com até 2 s ou 3% de diferença;
- resultado completo: o vídeo tem imagem e anda, os controles estão inteiros ou sumiram, e o vídeo está no lugar pedido, com até 3 s de diferença. Ao pular, o vídeo está no lugar e a página mostra que espera.

| Perfil e entrada    | Comando                      | Amostras | Até 100   | Ambíguas | p50 / p95 / pior | Sem resposta | Maior tempo sem quadro | Meta     |
| ------------------- | ---------------------------- | -------: | --------- | -------: | ---------------- | -----------: | ---------------------: | -------- |
| Computador, mouse   | começar o filme              |       10 | 0 (0%)    |        0 | 433 / 515 / 515  |            0 |                    164 | aberta   |
| Computador, mouse   | mostrar os controles         |       10 | 10 (100%) |        0 | 82 / 84 / 84     |            0 |                     23 | cumprida |
| Computador, mouse   | pausar                       |       10 | 10 (100%) |        0 | 96 / 97 / 97     |            0 |                     32 | cumprida |
| Computador, mouse   | continuar                    |       10 | 10 (100%) |        0 | 82 / 98 / 98     |            0 |                     26 | cumprida |
| Computador, mouse   | avançar 10 s                 |       20 | 20 (100%) |        0 | 96 / 98 / 99     |            0 |                     34 | cumprida |
| Computador, mouse   | voltar 10 s                  |       10 | 9 (90%)   |        1 | 97 / 108 / 108   |            0 |                     33 | parcial  |
| Computador, mouse   | pular para onde não carregou |       10 | 6 (60%)   |        4 | 95 / 112 / 112   |            0 |                     33 | parcial  |
| Computador, mouse   | pausar, à espera da rede     |       10 | 9 (90%)   |        1 | 83 / 109 / 109   |            0 |                     31 | parcial  |
| Computador, mouse   | continuar, à espera da rede  |       10 | 9 (90%)   |        0 | 96 / 110 / 110   |            0 |                     33 | parcial  |
| Computador, teclado | começar o filme              |       10 | 0 (0%)    |        0 | 374 / 391 / 391  |            0 |                    156 | aberta   |
| Computador, teclado | mostrar os controles         |       10 | 9 (90%)   |        1 | 76 / 107 / 107   |            0 |                     45 | parcial  |
| Computador, teclado | pausar                       |       10 | 10 (100%) |        0 | 25 / 31 / 31     |            0 |                     31 | cumprida |
| Computador, teclado | continuar                    |       10 | 10 (100%) |        0 | 29 / 34 / 34     |            0 |                     33 | cumprida |
| Computador, teclado | avançar 10 s                 |       20 | 20 (100%) |        0 | 28 / 37 / 38     |            0 |                     37 | cumprida |
| Computador, teclado | voltar 10 s                  |       10 | 10 (100%) |        0 | 32 / 37 / 37     |            0 |                     34 | cumprida |
| Computador, teclado | pular para onde não carregou |       10 | 10 (100%) |        0 | 22 / 34 / 34     |            0 |                     33 | cumprida |
| Computador, teclado | pausar, à espera da rede     |       10 | 10 (100%) |        0 | 24 / 33 / 33     |            0 |                     33 | cumprida |
| Computador, teclado | continuar, à espera da rede  |       10 | 10 (100%) |        0 | 29 / 33 / 33     |            0 |                     18 | cumprida |
| Celular, toque      | começar o filme              |       10 | 0 (0%)    |        0 | 713 / 813 / 813  |            0 |                    462 | aberta   |
| Celular, toque      | mostrar os controles         |       20 | 0 (0%)    |        0 | 260 / 292 / 294  |            0 |                    161 | aberta   |
| Celular, toque      | pausar                       |       10 | 0 (0%)    |        1 | 218 / 254 / 254  |            0 |                    141 | aberta   |
| Celular, toque      | continuar                    |       10 | 0 (0%)    |        0 | 184 / 213 / 213  |            0 |                     84 | aberta   |
| Celular, toque      | avançar 10 s                 |       20 | 0 (0%)    |        8 | 188 / 232 / 242  |            0 |                    134 | aberta   |
| Celular, toque      | voltar 10 s                  |       10 | 0 (0%)    |        3 | 207 / 262 / 262  |            0 |                    140 | aberta   |
| Celular, toque      | esconder os controles        |       10 | 0 (0%)    |        1 | 248 / 328 / 328  |            0 |                    171 | aberta   |
| Celular, toque      | pular para onde não carregou |       10 | 0 (0%)    |        0 | 266 / 342 / 342  |            0 |                    213 | aberta   |
| Celular, toque      | pausar, à espera da rede     |       10 | 0 (0%)    |        2 | 189 / 219 / 219  |            0 |                    106 | aberta   |
| Celular, toque      | continuar, à espera da rede  |       10 | 0 (0%)    |        0 | 175 / 203 / 203  |            0 |                     62 | aberta   |

O primeiro comando de cada abertura é começar o filme. Não houve resposta errada, e todo pulo terminou no lugar pedido. As linhas parciais do computador perdem de uma a quatro amostras em dez, entre 101 e 112 ms: não se decidem nesta máquina.

### Até o vídeo

| Perfil e entrada    | Comando                      | Resultado completo    | Nunca |
| ------------------- | ---------------------------- | --------------------- | ----: |
| Computador, mouse   | começar o filme              | 661 / 1.547 / 1.547   |     0 |
| Computador, mouse   | mostrar os controles         | 299 / 301 / 301       |     0 |
| Computador, mouse   | pausar                       | 96 / 97 / 97          |     0 |
| Computador, mouse   | continuar                    | 82 / 98 / 98          |     0 |
| Computador, mouse   | avançar 10 s                 | 131 / 165 / 168       |     0 |
| Computador, mouse   | voltar 10 s                  | 131 / 148 / 148       |     0 |
| Computador, mouse   | pular para onde não carregou | 611 / 627 / 627       |     0 |
| Computador, mouse   | pausar, à espera da rede     | 83 / 109 / 109        |     0 |
| Computador, mouse   | continuar, à espera da rede  | 96 / 110 / 110        |     0 |
| Computador, teclado | começar o filme              | 626 / 1.229 / 1.229   |     0 |
| Computador, teclado | mostrar os controles         | 293 / 300 / 300       |     0 |
| Computador, teclado | pausar                       | 25 / 31 / 31          |     0 |
| Computador, teclado | continuar                    | 29 / 34 / 34          |     0 |
| Computador, teclado | avançar 10 s                 | 59 / 63 / 65          |     0 |
| Computador, teclado | voltar 10 s                  | 49 / 69 / 69          |     0 |
| Computador, teclado | pular para onde não carregou | 539 / 549 / 549       |     0 |
| Computador, teclado | pausar, à espera da rede     | 24 / 33 / 33          |     0 |
| Computador, teclado | continuar, à espera da rede  | 29 / 33 / 33          |     0 |
| Celular, toque      | começar o filme              | 2.709 / 3.134 / 3.134 |     0 |
| Celular, toque      | mostrar os controles         | 470 / 501 / 501       |     0 |
| Celular, toque      | pausar                       | 218 / 254 / 254       |     0 |
| Celular, toque      | continuar                    | 184 / 213 / 213       |     0 |
| Celular, toque      | avançar 10 s                 | 233 / 320 / 331       |     0 |
| Celular, toque      | voltar 10 s                  | 254 / 312 / 312       |     0 |
| Celular, toque      | esconder os controles        | 543 / 566 / 566       |     0 |
| Celular, toque      | pular para onde não carregou | 791 / 857 / 857       |     0 |
| Celular, toque      | pausar, à espera da rede     | 189 / 219 / 219       |     0 |
| Celular, toque      | continuar, à espera da rede  | 175 / 203 / 203       |     0 |

Começar inclui achar a fonte, abrir o vídeo e a primeira imagem. Mostrar e esconder incluem a transição de 300 ms, que é do desenho. Em todas as 30 aberturas, o filme seguia sem dados depois de pausar e continuar: os dois comandos respondem sem esperar a rede.

A cadência do próprio vídeo não foi medida. O Chrome headless decodifica e desenha por software, sem tela.

### Página pronta

Página do título, p50 / p95 / pior em ms. Primeira pintura e página utilizável: mouse 532 / 1.676 / 1.676 e 1.621 / 3.117 / 3.117, teclado 536 / 576 / 576 e 1.626 / 1.736 / 1.736, celular 968 / 2.408 / 2.408 e 7.184 / 8.751 / 8.751. O pôster já estava no lugar quando a página ficou utilizável.

### Quadros

| Perfil e entrada    | Trecho                  | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ----------------------- | ------: | ----------------: | -------------------: |
| Computador, mouse   | algo se move            |      58 |             11,48 |       153 (1 quadro) |
| Computador, mouse   | do comando ao resultado |     391 |              8,37 |      131 (4 quadros) |
| Computador, teclado | algo se move            |      60 |              9,00 |       140 (1 quadro) |
| Computador, teclado | do comando ao resultado |     316 |              7,82 |      103 (4 quadros) |
| Celular, toque      | algo se move            |     218 |             11,85 |       76 (3 quadros) |
| Celular, toque      | do comando ao resultado |     841 |             16,36 |      245 (9 quadros) |

O que se move são os controles que aparecem e somem. São poucos quadros: no computador, o pior 1% é um só.

### Carga

| Rodada | Perfil     | Aberturas | Índice de velocidade | CPU antes / depois, na mediana |
| ------ | ---------- | --------: | -------------------: | ------------------------------ |
| 1      | computador |         8 |                  739 | 21% / 52%                      |
| 1      | celular    |         4 |                  711 | 58% / 62%                      |
| 2      | computador |         6 |                  714 | 100% / 100%                    |
| 2      | celular    |         3 |                  736 | 57% / 48%                      |
| 3      | computador |         6 |                  717 | 27% / 30%                      |
| 3      | celular    |         3 |                  725 | 26% / 32%                      |

A segunda rodada do computador teve a CPU cheia na mediana, e os números dela ficaram iguais aos das outras. O medidor custou no máximo 1,12 ms por quadro no computador e 3,02 no celular.

### Pistas, sem teste

- **Começar o filme:** o player só entra na página depois do toque. O maior tempo sem quadro foi de 164 ms no computador e 462 no celular.
- **Mouse contra teclado:** pausar leva 96 ms com o mouse e 25 pelo teclado. O botão age ao soltar, e só isso são 50 ms.
- **Toque na imagem:** mostrar ou esconder os controles leva cerca de 250 ms no celular, contra 184 a 218 de um toque em pausar ou continuar.
- **Barra no celular:** nos ensaios, tocar na barra fez os controles sumirem e voltarem com o filme à espera. Não foi medido. O `tapped` de `frontend/src/ui/player-fade.ts` só reconhece como controle o botão, o `[role=slider]`, o `[data-volume-slider]` e o `dialog`.

### Abertura e barra de avanço (#4827, 28/12)

A [revelação em etapas do React](https://react.dev/reference/react/Suspense#revealing-nested-content-as-it-loads) deixa uma segunda espera dentro da primeira. Aqui o retângulo vazio podia ficar até o player chegar, mesmo com a tela de procura pronta. Repeti no Chrome headless com React de produção e módulos entregues em 55 e 135 ms. Em dez pares alternados, a primeira troca do retângulo passou de 314 para 82 ms na mediana. Antes, nas dez vezes, já entrou o player. Depois, nas dez entrou primeiro a procura. É o momento em que o React muda a página, não o primeiro quadro do vídeo.

No fluxo real da fixture, com o vídeo de teste de 131 s, alternei base, mudança, base e mudança no mesmo PC. Foram cinco aberturas por entrada a cada rodada. A primeira dupla percorreu os controles, a segunda terminou após iniciar o vídeo. A base já tinha a correção da barra e ainda usava os dois fallbacks. O primeiro sinal é a tela do player no quadro observado após o comando. O vídeo precisa ter avançado e ter dados para continuar. Medianas em ms, incluindo os 50 ms do toque ou clique.

| Entrada       | Primeiro sinal, dupla 1 | Primeiro sinal, dupla 2 | Primeiro sinal, dez aberturas | Vídeo, dez aberturas |
| ------------- | ----------------------: | ----------------------: | ----------------------------: | -------------------: |
| Mouse         |               353 → 193 |               344 → 191 |                     347 → 192 |            517 → 507 |
| Teclado       |               311 → 134 |               294 → 124 |                     299 → 126 |            462 → 454 |
| Toque emulado |               811 → 696 |               721 → 666 |                     761 → 670 |        2.310 → 2.149 |

O primeiro sinal veio antes nas duas duplas e ainda passa de 100 ms. Não atribuo a mesma melhora ao vídeo. Com teclado, por exemplo, a segunda dupla passou de 429 para 462 ms até o vídeo avançar. No celular emulado, a base variou 90 ms entre rodadas. Nos cinco toques da primeira rodada com a mudança, tocar na trilha a 60% do vídeo levou à posição pedida, sem ocultar os controles nem por um instante durante a espera. Os demais botões oscilaram nas duas direções, sem prova de ganho.

A abertura usa a mesma espera das folhas do site, com o espaço reservado fora do Suspense. Os dois módulos continuam sob demanda. Passar o mouse, mudar o foco ou cancelar o toque não baixa o player. O custo de manutenção é manter o espaço reservado e propagar a falha da importação à página. O jogo e o painel ficam no mesmo dono durante a troca.

Na imagem, o próprio pointerup alterna os controles, sem prazo para um segundo toque. A medição inclui os 50 ms com o dedo na tela e o começo da transição de 300 ms até cruzar o limiar de opacidade. Na barra, tocar na trilha fora do controle deslizante também disparava essa troca. A trilha inteira agora conta como controle. Pausa, continuação e saltos pelos botões continuam esperando o clique para permitir cancelar. A espera pela rede, os quadros caros da transição e o custo de atualizar os controles não foram alvo da troca da tela inicial.

### Tela de carregamento antes do toque (#4827, 30/12)

Medido num Ryzen 5 3600 livre, com índice de velocidade de 2.000 a 2.500, contra os 711 a 739 da primeira máquina. Aqui o perfil do celular já dá um veredito. Os outros comandos do player ficam de 71 a 89 ms na mediana com o mouse e de 24 a 83 ms pelo teclado. No celular emulado eles passam de 100 ms e continuam abertos.

Começar o filme era o pior: a caixa vazia aparecia logo, e a tela de carregamento esperava os 24 kB dela, que disputavam a rede com os 90 kB do player. Agora ela vem quando a página do título descansa, como os Parecidos. O player continua esperando o toque.

Toque 1 s depois de a página ficar utilizável, dez aberturas por entrada, em duas duplas de builds com a ordem trocada. Do comando até a tela de carregamento, em ms, mediana e pior:

| Entrada       | Antes     | Depois    |
| ------------- | --------- | --------- |
| Mouse         | 210 / 227 | 103 / 120 |
| Teclado       | 161 / 165 | 40 / 48   |
| Toque emulado | 663 / 675 | 236 / 273 |

A pior amostra de depois ficou abaixo da melhor de antes nas três entradas. O teclado cumpre a meta. No mouse, uns 60 ms são o botão abaixado. No toque, o dedo toma de 70 a 95 ms, e a tarefa que troca a tela, uns 120 ms com a CPU dividida por 4. No roteiro completo do celular (seis aberturas antes, três depois), a tela passou de 634 para 257 ms, o vídeo continuou começando no mesmo tempo (1.963 e 1.972 ms), e a página, ficando utilizável no mesmo tempo (6.299 e 6.316 ms).

Esperar 1 s com a página aberta, junto da procura antecipada das fontes (#3241), foi descartado. O arquivo chegava cerca de 1,45 s depois de a página ficar utilizável, e no roteiro do celular o toque vinha antes (634 e 649 ms).

## Perfil e Conta ([#4449](https://github.com/YgorPerez/filmes/issues/4449))

**No computador, escolher um perfil responde dentro da meta, e nenhum quadro mostrou o nome de um perfil com a página de outro. O menu é o que demora: 244 ms com o mouse para abrir na primeira vez e 229 para fechar.** O que falta está em [#4841](https://github.com/YgorPerez/filmes/issues/4841).

A Casa de teste tem três perfis inventados. Cada abertura começa em Você, entra em Ajustes e na página da Conta e volta duas vezes. No computador, abre o menu do perfil, fecha e abre de novo. Escolhe o segundo perfil, abre Você, escolhe o primeiro e abre Você outra vez. No celular, os perfis ficam na própria página Você, e o menu não se aplica.

**Resposta certa:**

- abrir uma página e voltar: a página diz que está carregando ou já é a pedida;
- abrir Você: a aba fica marcada;
- menu: está à vista, ou saiu;
- escolher: o rosto escolhido muda de aparência, ou a página já é a do novo perfil;
- resultado completo: a página pedida está inteira, e o endereço, o nome no menu e o perfil do documento são da mesma Pessoa. Depois de escolher, é o Início do novo perfil.

Em todo quadro, o nome à vista foi comparado com o perfil do documento. Nenhum discordou.

| Perfil e entrada    | Comando                    | Amostras | Até 100   | Ambíguas | p50 / p95 / pior | Sem resposta | Maior tempo sem quadro | Meta     |
| ------------------- | -------------------------- | -------: | --------- | -------: | ---------------- | -----------: | ---------------------: | -------- |
| Computador, mouse   | abrir Ajustes              |       10 | 0 (0%)    |        1 | 116 / 151 / 151  |            0 |                     62 | aberta   |
| Computador, mouse   | abrir a Conta              |       10 | 10 (100%) |        0 | 89 / 95 / 95     |            0 |                     54 | cumprida |
| Computador, mouse   | voltar                     |       20 | 12 (60%)  |        7 | 98 / 103 / 120   |            0 |                     43 | parcial  |
| Computador, mouse   | abrir o menu, primeira vez |       10 | 0 (0%)    |        0 | 244 / 268 / 268  |            0 |                     86 | aberta   |
| Computador, mouse   | fechar o menu              |       10 | 0 (0%)    |        0 | 229 / 240 / 240  |            0 |                     33 | aberta   |
| Computador, mouse   | abrir o menu de novo       |       20 | 0 (0%)    |        0 | 130 / 147 / 147  |            0 |                     61 | aberta   |
| Computador, mouse   | escolher o perfil          |       20 | 19 (95%)  |        0 | 93 / 99 / 133    |            0 |                   2023 | cumprida |
| Computador, mouse   | abrir Você                 |       20 | 20 (100%) |        0 | 25 / 27 / 28     |            0 |                     82 | cumprida |
| Computador, teclado | abrir Ajustes              |       10 | 10 (100%) |        0 | 32 / 45 / 45     |            0 |                     40 | cumprida |
| Computador, teclado | abrir a Conta              |       10 | 10 (100%) |        0 | 27 / 33 / 33     |            0 |                     54 | cumprida |
| Computador, teclado | voltar                     |       20 | 20 (100%) |        0 | 34 / 40 / 40     |            0 |                     36 | cumprida |
| Computador, teclado | abrir o menu, primeira vez |       10 | 0 (0%)    |        0 | 182 / 197 / 197  |            0 |                     84 | aberta   |
| Computador, teclado | fechar o menu              |       10 | 0 (0%)    |        0 | 163 / 167 / 167  |            0 |                     34 | aberta   |
| Computador, teclado | abrir o menu de novo       |       20 | 20 (100%) |        0 | 71 / 80 / 83     |            0 |                     67 | cumprida |
| Computador, teclado | escolher o perfil          |       20 | 20 (100%) |        0 | 24 / 31 / 34     |            0 |                    215 | cumprida |
| Computador, teclado | abrir Você                 |       20 | 20 (100%) |        0 | 61 / 70 / 79     |            0 |                     79 | cumprida |
| Celular, toque      | abrir Ajustes              |       10 | 0 (0%)    |        0 | 231 / 246 / 246  |            0 |                    111 | aberta   |
| Celular, toque      | abrir a Conta              |       10 | 0 (0%)    |        0 | 162 / 188 / 188  |            0 |                    374 | aberta   |
| Celular, toque      | voltar                     |       20 | 0 (0%)    |        7 | 196 / 258 / 300  |            0 |                    189 | aberta   |
| Celular, toque      | escolher o perfil          |       20 | 0 (0%)    |        8 | 131 / 151 / 158  |            0 |                   1682 | aberta   |
| Celular, toque      | abrir Você                 |       20 | 2 (10%)   |       18 | 129 / 202 / 219  |            0 |                    402 | parcial  |

O primeiro comando de cada abertura é abrir Ajustes.

**O fluxo foi medido duas vezes, e só a segunda conta.** Escolher um perfil carrega outro documento, e na primeira vez o medidor perdia os últimos quadros da página que saía. Escolher com o mouse parecia levar 500 ms na mediana, com 19 de 20 amostras ambíguas. Agora cada leitura sai da página na hora. Nos outros comandos do computador, as medianas das duas vezes ficaram a até 8 ms uma da outra.

### Até a página inteira

| Perfil e entrada    | Comando                    | Resultado completo    | Nunca |
| ------------------- | -------------------------- | --------------------- | ----: |
| Computador, mouse   | abrir Ajustes              | 116 / 151 / 151       |     0 |
| Computador, mouse   | abrir a Conta              | 505 / 669 / 669       |     0 |
| Computador, mouse   | voltar                     | 98 / 103 / 120        |     0 |
| Computador, mouse   | abrir o menu, primeira vez | 244 / 268 / 268       |     0 |
| Computador, mouse   | fechar o menu              | 229 / 240 / 240       |     0 |
| Computador, mouse   | abrir o menu de novo       | 130 / 147 / 147       |     0 |
| Computador, mouse   | escolher o perfil          | 513 / 2.493 / 2.926   |     0 |
| Computador, mouse   | abrir Você                 | 129 / 482 / 485       |     0 |
| Computador, teclado | abrir Ajustes              | 64 / 76 / 76          |     0 |
| Computador, teclado | abrir a Conta              | 441 / 522 / 522       |     0 |
| Computador, teclado | voltar                     | 34 / 40 / 40          |     0 |
| Computador, teclado | abrir o menu, primeira vez | 182 / 197 / 197       |     0 |
| Computador, teclado | fechar o menu              | 163 / 167 / 167       |     0 |
| Computador, teclado | abrir o menu de novo       | 71 / 80 / 83          |     0 |
| Computador, teclado | escolher o perfil          | 410 / 485 / 540       |     0 |
| Computador, teclado | abrir Você                 | 414 / 425 / 426       |     0 |
| Celular, toque      | abrir Ajustes              | 329 / 407 / 407       |     0 |
| Celular, toque      | abrir a Conta              | 1.315 / 1.351 / 1.351 |     0 |
| Celular, toque      | voltar                     | 196 / 258 / 300       |     0 |
| Celular, toque      | escolher o perfil          | 858 / 2.810 / 2.881   |     0 |
| Celular, toque      | abrir Você                 | 984 / 1.326 / 1.375   |     0 |

Os dois primeiros perfis escolhidos em cada rodada levaram de 2,0 a 2,9 s com o mouse e de 2,3 a 2,9 no celular. O servidor acabava de subir e ainda não tinha montado o Início de nenhum dos dois. O teclado vem depois do mouse na mesma rodada, e por isso não tem esse caso.

O teste "two faces pressed in a row open one profile, the same everywhere" segura a troca e aperta dois rostos seguidos: vale o primeiro, e o nome é o mesmo em toda a página.

### Página pronta

Página Você, p50 / p95 / pior em ms. Primeira pintura e página utilizável: mouse 520 / 664 / 664 e 1.357 / 1.502 / 1.502, teclado 488 / 572 / 572 e 1.303 / 1.424 / 1.424, celular 1.072 / 1.428 / 1.428 e 5.679 / 6.361 / 6.361. Os rostos já estavam no lugar.

### Quadros

| Perfil e entrada    | Trecho                  | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ----------------------- | ------: | ----------------: | -------------------: |
| Computador, mouse   | algo se move            |      66 |             18,81 |       159 (1 quadro) |
| Computador, mouse   | do comando ao resultado |     484 |             10,16 |      140 (5 quadros) |
| Computador, teclado | algo se move            |      70 |                20 |       170 (1 quadro) |
| Computador, teclado | do comando ao resultado |     389 |             11,10 |      150 (4 quadros) |
| Celular, toque      | do comando ao resultado |     594 |                22 |      314 (6 quadros) |

O que se move é o menu, que só existe no computador. São poucos quadros, e o pior 1% é um só.

### Carga

| Rodada | Perfil     | Aberturas | Índice de velocidade | CPU antes / depois, na mediana |
| ------ | ---------- | --------: | -------------------: | ------------------------------ |
| 1      | computador |         8 |                  727 | 24% / 86%                      |
| 1      | celular    |         4 |                  721 | 25% / 36%                      |
| 2      | computador |         6 |                  707 | 45% / 67%                      |
| 2      | celular    |         3 |                  733 | 33% / 30%                      |
| 3      | computador |         6 |                  736 | 32% / 46%                      |
| 3      | celular    |         3 |                  737 | 60% / 30%                      |

O medidor custou no máximo 0,43 ms por quadro no computador e 1,92 no celular.

### Pistas, sem teste

- **Fechar o menu** leva 229 ms com o mouse e 163 pelo teclado em toda rodada. Um número tão firme parece a duração de uma transição.
- **Primeira abertura do menu:** 244 ms com o mouse, contra 130 nas seguintes.
- **Escolher um perfil** carrega um documento inteiro. Até ele aparecer, houve até 215 ms sem quadro no computador e 515 no celular, e até 2,0 s nas primeiras trocas da rodada.

## Sessões e votação ([#4452](https://github.com/YgorPerez/filmes/issues/4452))

**Votar cumpre a meta pelo teclado (27 ms) e fica perto dela com o mouse (95 ms na mediana, 112 no pior). Cada um dos 180 votos caiu uma vez, no título certo. Mas recarregar a página perde votos ainda não enviados: aconteceu em 30 de 30 aberturas.** O defeito e o que falta das metas estão em [#4846](https://github.com/YgorPerez/filmes/issues/4846).

Uma Sessão de teste com dez títulos, aberta pelo link de um Presente, com um participante novo a cada abertura. Cada uma:

1. Vota "Topo" e "Quero", recarrega a página e confere que está no mesmo título.
2. Vota "Não", que vai na hora para o servidor.
3. Dá dois votos com 120 ms entre eles e desfaz o último.
4. Abre "Já vi" e volta à votação sem responder.
5. Vota mais uma vez. No celular, arrasta o cartão e solta.
6. Recarrega e conta os votos que o rascunho guarda.

No teclado são as setas. O tempo de arrastar começa no primeiro `touchmove`, e o de soltar, no `pointerup`.

**Resposta certa:**

- votar e soltar: o contador avança um, e o cartão da frente é o que estava atrás;
- dois votos seguidos: o contador avança dois, sem passar disso;
- desfazer: o contador volta um;
- "Já vi" e voltar: a pergunta aparece, e o mesmo título volta;
- arrastar: o cartão sai do lugar;
- resultado completo: tudo isso, com a imagem do cartão da frente no lugar.

| Perfil e entrada    | Comando             | Amostras | Até 100   | Ambíguas | p50 / p95 / pior | Sem resposta | Maior tempo sem quadro | Meta     |
| ------------------- | ------------------- | -------: | --------- | -------: | ---------------- | -----------: | ---------------------: | -------- |
| Computador, mouse   | votar               |       30 | 25 (83%)  |        5 | 95 / 112 / 112   |            0 |                     42 | parcial  |
| Computador, mouse   | votar Não           |       10 | 8 (80%)   |        2 | 96 / 105 / 105   |            0 |                     29 | parcial  |
| Computador, mouse   | dois votos seguidos |       20 | 19 (95%)  |        0 | 95 / 97 / 113    |            0 |                     34 | cumprida |
| Computador, mouse   | desfazer            |       10 | 10 (100%) |        0 | 95 / 96 / 96     |            0 |                     29 | cumprida |
| Computador, mouse   | Já vi               |       10 | 10 (100%) |        0 | 92 / 96 / 96     |            0 |                     36 | cumprida |
| Computador, mouse   | voltar à votação    |       10 | 10 (100%) |        0 | 80 / 96 / 96     |            0 |                     26 | cumprida |
| Computador, teclado | votar               |       30 | 30 (100%) |        0 | 27 / 33 / 34     |            0 |                     33 | cumprida |
| Computador, teclado | votar Não           |       10 | 10 (100%) |        0 | 24 / 31 / 31     |            0 |                     17 | cumprida |
| Computador, teclado | dois votos seguidos |       20 | 20 (100%) |        0 | 23 / 29 / 33     |            0 |                     26 | cumprida |
| Computador, teclado | desfazer            |       10 | 10 (100%) |        0 | 23 / 28 / 28     |            0 |                     17 | cumprida |
| Computador, teclado | Já vi               |       10 | 10 (100%) |        0 | 28 / 33 / 33     |            0 |                     22 | cumprida |
| Computador, teclado | voltar à votação    |       10 | 10 (100%) |        0 | 29 / 33 / 33     |            0 |                     33 | cumprida |
| Celular, toque      | votar               |       20 | 0 (0%)    |        1 | 187 / 245 / 261  |            0 |                    127 | aberta   |
| Celular, toque      | votar Não           |       10 | 0 (0%)    |        0 | 184 / 208 / 208  |            0 |                     94 | aberta   |
| Celular, toque      | dois votos seguidos |       20 | 0 (0%)    |        1 | 167 / 199 / 205  |            0 |                    100 | aberta   |
| Celular, toque      | desfazer            |       10 | 0 (0%)    |        0 | 182 / 211 / 211  |            0 |                     89 | aberta   |
| Celular, toque      | Já vi               |       10 | 0 (0%)    |        2 | 215 / 228 / 228  |            0 |                    127 | aberta   |
| Celular, toque      | voltar à votação    |       10 | 0 (0%)    |        1 | 173 / 198 / 198  |            0 |                     85 | aberta   |
| Celular, toque      | arrastar o cartão   |       10 | 10 (100%) |        0 | 41 / 62 / 62     |            0 |                     28 | cumprida |
| Celular, toque      | soltar o cartão     |       10 | 9 (90%)   |        1 | 87 / 102 / 102   |            0 |                     68 | parcial  |

O primeiro comando de cada abertura é votar: 95 / 112 / 112 ms com o mouse (6 de 10 na meta), 28 / 32 / 32 pelo teclado (10 de 10) e 232 / 261 / 261 no celular (0 de 10). Não houve resposta errada.

### Votos perdidos ao recarregar

"Topo" e "Quero" ficam num rascunho do navegador até o fim. No fim de cada abertura, o rascunho tinha quatro votos. Depois de recarregar, tinha dois, nas 30 aberturas.

Nos ensaios, o servidor pôs um título novo na frente da lista depois do "Não". O `readDraft` de `frontend/src/ui/vote-sides.ts` só aproveita os votos seguidos a partir do primeiro título, e o rascunho menor é gravado por cima. No passo 1, ainda sem "Não", recarregar guardou todos os votos.

### Próximo cartão e servidor

| Perfil e entrada    | Comando             | Resultado completo    | Nunca |
| ------------------- | ------------------- | --------------------- | ----: |
| Computador, mouse   | votar               | 95 / 112 / 112        |     0 |
| Computador, mouse   | recarregar a página | 577 / 644 / 644       |     0 |
| Computador, mouse   | votar Não           | 96 / 105 / 105        |     0 |
| Computador, mouse   | dois votos seguidos | 96 / 410 / 662        |     0 |
| Computador, mouse   | desfazer            | 95 / 96 / 96          |     0 |
| Computador, mouse   | Já vi               | 92 / 96 / 96          |     0 |
| Computador, mouse   | voltar à votação    | 80 / 96 / 96          |     0 |
| Computador, teclado | votar               | 27 / 33 / 34          |     0 |
| Computador, teclado | recarregar a página | 597 / 654 / 654       |     0 |
| Computador, teclado | votar Não           | 24 / 31 / 31          |     0 |
| Computador, teclado | dois votos seguidos | 28 / 246 / 268        |     0 |
| Computador, teclado | desfazer            | 23 / 28 / 28          |     0 |
| Computador, teclado | Já vi               | 28 / 33 / 33          |     0 |
| Computador, teclado | voltar à votação    | 29 / 33 / 33          |     0 |
| Celular, toque      | votar               | 187 / 245 / 261       |     0 |
| Celular, toque      | recarregar a página | 1.659 / 1.741 / 1.741 |     0 |
| Celular, toque      | votar Não           | 184 / 208 / 208       |     0 |
| Celular, toque      | dois votos seguidos | 311 / 646 / 652       |     0 |
| Celular, toque      | desfazer            | 182 / 211 / 211       |     0 |
| Celular, toque      | Já vi               | 215 / 228 / 228       |     0 |
| Celular, toque      | voltar à votação    | 173 / 198 / 198       |     0 |
| Celular, toque      | arrastar o cartão   | 41 / 62 / 62          |     0 |
| Celular, toque      | soltar o cartão     | 87 / 102 / 102        |     0 |

"Recarregar a página" conta do começo da carga até o título em que ela estava, com a imagem.

O "Não" sai para o servidor em 81 ms com o mouse, 14 pelo teclado e 156 no celular, e a resposta chega em 332, 266 e 420 (medianas). O cartão seguinte não espera por ela.

O teste "hurried votes go one to each title, once, while the server is late" segura a resposta do servidor e vota três vezes: os dois "Não" vão um para cada título, e a resposta atrasada não troca o cartão da frente.

### Página pronta

Página da votação, p50 / p95 / pior em ms. Primeira pintura e página utilizável: mouse 648 / 880 / 880 e 1.678 / 1.933 / 1.933, teclado 624 / 776 / 776 e 1.662 / 1.845 / 1.845, celular 1.416 / 1.720 / 1.720 e 7.310 / 7.830 / 7.830. O pôster já estava no lugar.

### Quadros

| Perfil e entrada    | Trecho                  | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ----------------------- | ------: | ----------------: | -------------------: |
| Computador, mouse   | algo se move            |     516 |              3,32 |       52 (6 quadros) |
| Computador, mouse   | do comando ao resultado |     218 |              8,71 |      115 (3 quadros) |
| Computador, teclado | algo se move            |     509 |              3,25 |       52 (6 quadros) |
| Computador, teclado | do comando ao resultado |     120 |             14,03 |      106 (2 quadros) |
| Celular, toque      | algo se move            |     591 |              9,66 |      182 (6 quadros) |
| Celular, toque      | do comando ao resultado |     349 |             18,37 |      340 (4 quadros) |

O que se move é o cartão. No computador, a média fica dentro do número da meta, mas é só da thread principal e não prova a cadência.

### Carga

| Rodada | Perfil     | Aberturas | Índice de velocidade | CPU antes / depois, na mediana |
| ------ | ---------- | --------: | -------------------: | ------------------------------ |
| 1      | computador |         8 |                  728 | 27% / 49%                      |
| 1      | celular    |         4 |                  731 | 20% / 100%                     |
| 2      | computador |         6 |                  730 | 37% / 57%                      |
| 2      | celular    |         3 |                  730 | 31% / 55%                      |
| 3      | computador |         6 |                  741 | 28% / 32%                      |
| 3      | celular    |         3 |                  744 | 31% / 23%                      |

O medidor custou no máximo 0,15 ms por quadro no computador e 0,60 no celular.

### Pistas, sem teste

- **Mouse contra teclado:** votar leva 95 ms com o mouse e 27 pelo teclado. O botão age ao soltar, e só isso são 50 ms.
- **Celular:** arrastar responde em 41 ms e soltar em 87, contra 187 de um toque no botão.
- **Dois votos seguidos:** a imagem do segundo cartão ficou pronta em até 662 ms com o mouse e 652 no celular. Parece que só a do cartão seguinte é adiantada.

### Dois votos rápidos (#4846, 28/12)

O botão chama a mesma operação que soltar o cartão. Como na [decomposição da latência de interação](https://web.dev/articles/optimize-inp), importa de onde começa a conta. No arrasto ela começa no pointerup. No botão inclui segurar 50 ms e chegar ao click. O Não grava em paralelo. Desfazer, Já vi e voltar à votação também esperam o clique. Mantivemos a possibilidade de cancelar. O custo de redesenhar a pergunta e os quadros lentos do arrasto continuam em aberto. A perda de votos ao recarregar foi tratada em #4995.

Testei [adiantar a imagem responsiva](https://web.dev/articles/preload-responsive-images) com o mesmo seletor de tamanho do cartão. No Chrome headless, em dez pares alternados com os JPEGs gerados pela fixture e rede móvel simulada, o tempo residual para decodificar a terceira imagem passou de 255 para 3 ms na mediana. O primeiro cartaz levou 689 ms nas duas versões. Na rede do computador o terceiro já estava pronto (0,3 ms nos dois casos), por isso só se adianta em telas abaixo de 540 px.

Repeti com o componente e o TmdbImage em React de produção, isolados do restante da Sessão. Após um segundo de leitura e dois votos separados por 170 ms, medi do segundo comando até o primeiro quadro com a imagem completa. Em dez pares alternados, a mediana passou de 351 para 6 ms e o pior de 367 para 12 ms. O primeiro cartão passou de 755 para 753 ms (pior de 894 para 866). A máquina estava ocupada. A prova mais direta é que nos dez pares o terceiro pedido começou só depois de os outros dois terminarem, com 10 a 19 ms de intervalo. Uma rodada anterior na mesma máquina oscilou de 747 para 757 ms no primeiro cartão.

Se a votação parar ali, sobra um pedido de prioridade baixa, 56.182 bytes no exemplo de 780 px. Em tela larga saíram só dois pedidos. Alternar de larga para estreita, voltar e estreitar de novo não repetiu a transferência. O componente acompanha o tamanho da tela e o fim das duas imagens enquanto o cartão está na frente. A imagem adiantada fica oculta, sem acrescentar um cartão ao leitor de tela. Esses tempos isolam o carregamento, não medem toda a reação ao voto.

## O que falta

- As linhas abertas e parciais de cada seção, nos tickets dela.
- O perfil do celular numa máquina com índice de velocidade de 1.000 ou mais.
- Aparelho físico, GPU e cadência exibida. Nada aqui os mede.
- Os testes de resposta atrasada, que só rodam no computador.

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho. O nome depois de `on the` é `settings`, `player`, `profiles` ou `votes`:

```sh
export E2E_SPECS=flow-baselines.e2e.ts E2E_FLOW_OUT=/tmp/settings.jsonl
E2E_FLOW_LAUNCHES=4 E2E_FLOW_ROUND=1 pnpm exec playwright test --project desktop --workers=1 -g "on the settings"
E2E_FLOW_LAUNCHES=3 E2E_FLOW_TRACE=1 pnpm exec playwright test --project desktop --workers=1 -g "on the settings"
node scripts/flow-report.ts /tmp/settings.jsonl
```

Repita com `--project mobile`, alternando os perfis a cada rodada. A primeira linha de medida faz o build; com `E2E_BUILT=1`, as outras usam o que já existe.

## Retomada de #4814 e #4841 em 28/12

### Reprodução

A gravação continua em série e a confirmação depende da resposta positiva do servidor. A releitura da página agora corre em paralelo com a confirmação, como recomenda o [guia do INP para trabalho que pode esperar](https://web.dev/articles/optimize-inp). A releitura corre à parte, como um preload, e só entra na tela quando chega inteira: o `invalidate` do roteador troca a página pelo erro quando um carregador falha e termina como se tivesse dado certo. Se ela falha, o formulário fica como está e o motivo vai para o Relatório de falha. Se a Pessoa sai antes, mesmo com a gravação ainda sem resposta, a cópia antiga da página é descartada quando a saída termina, e a volta espera a resposta da gravação por até 5 s, metade do prazo de uma página. A gravação em si continua sem prazo (#3166). Passado esse tempo, a página abre com o que ela escolheu e “Salvando…”, pois cada gravação envia o formulário inteiro e a próxima precisa partir dessas escolhas. Uma gravação que falhou enquanto ela estava fora aparece na volta, com a escolha e o botão de tentar de novo. Só a página da gravação espera, e a página para onde ela foi não é lida de novo. As gravações de um formulário de uma pessoa saem uma por vez, mesmo que ela saia da página e volte, com ou sem `?pessoa=` no endereço: uma sem resposta segura a seguinte, que fica em “Salvando…”, e das que esperam só a última é enviada. O que chegou de outra rota (login vencido) ou de outro perfil não entra na tela. O teste segura as leituras, exige a confirmação e confere a caixa depois de sair e voltar.

Primeira comparação exploratória no mesmo PC, com uma rodada da base e duas da candidata no computador. São quatro mudanças isoladas por entrada na base e oito na candidata. Medianas em ms, arredondadas para o inteiro mais próximo. A máquina estava mais rápida que na medição de abertura deste arquivo.

| Comando                       | Mouse     | Teclado   | O que falta                                                                                                                                                     |
| ----------------------------- | --------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caixa mudou                   | 81 → 83   | 78 → 71   | A ação continua na soltura. Os 50 ms segurando preservam o [cancelamento pelo ponteiro](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html). |
| Confirmação depois de apertar | 272 → 154 | 262 → 146 | Ainda depende do envio e da resposta.                                                                                                                           |
| Duas mudanças, cada caixa     | 83 → 76   | 76 → 73   | Os envios continuam em série. Não há ganho demonstrado na caixa.                                                                                                |
| Sair para Ajustes             | 149 → 152 | 106 → 110 | A navegação do roteador e a leitura do contexto após invalidar continuam no caminho.                                                                            |
| Reabrir Reprodução            | 69 → 77   | 11 → 12   | O carregador consulta o perfil de reprodução. Amostra pequena demais para declarar 95%.                                                                         |

No celular simulado, duas aberturas da base deram 103 ms para uma caixa, 101 ms para cada uma em sequência, 272 ms para sair e 134 ms para reabrir. A confirmação demorou 666 ms. A pressão ocupa 50 ms antes do clique e a releitura de Reprodução inclui a chamada ao servidor. Faltou uma comparação válida com a candidata. Duas rodadas dela não produziram amostras e a repetição encontrou a base no diretório de build. Descartamos também a última rodada de computador com identificação incerta. A confirmação com a leitura parada ficou provada no e2e de computador.

No Redmi Note 11 Pro, com o servidor na mesma máquina de teste, a confirmação não ficou mais rápida: 518 → 509 ms na primeira troca e 271 → 274 ms na segunda, com diferença mediana por par de +1 e +7 ms (19 pares; o vigésimo ficou de fora porque a rodada da base parou por tempo esgotado). A mudança continua porque a confirmação deixa de depender da releitura, o que aparece quando ela demora ou falha.

Em 29/12, no mesmo celular (Chrome 159), medimos o toque direto na caixa de "Reproduzir o próximo episódio automaticamente" com e sem `touch-action: manipulation` na caixa e no rótulo, aplicado só no teste. A resposta foi mais rápida nos 40 pares, 20 logo depois de rolar e 20 com mais 400 ms de espera. O limite superior do primeiro sinal na tela, a partir do toque, caiu de 388 para 179 ms na mediana (p95 de 412 para 210 ms) e, com a espera, de 402 para 190 ms. O ganho está antes do clique. A gravação não ficou mais rápida, e a meta de 100 ms continua aberta: nenhum dos 80 toques chegou a ela. Cancelar, rolar e ampliar com a pinça a partir da caixa funcionaram, uma vez cada. Não testamos o toque duplo nem o toque no texto do rótulo. O Dono aceitou perder o zoom por toque duplo nesses alvos. Falta medir a versão implementada, no celular.

### Sair de Reprodução (#4814, 30/12)

Medido no mesmo Ryzen 5 3600 livre da tela de carregamento, com índice de velocidade de 2.300 a 2.500. A primeira saída para Ajustes esperava os 27,5 kB de código dessa página, e a segunda, já com o código, não. Agora ele vem quando Reprodução descansa, sem os dados da página.

Do comando até Ajustes, em ms, mediana e pior. São 20 aberturas por entrada no computador e dez no celular emulado, com a ordem dos builds trocada a cada dupla:

| Entrada       | Antes     | Depois    |
| ------------- | --------- | --------- |
| Mouse         | 174 / 176 | 85 / 87   |
| Teclado       | 125 / 135 | 25 / 33   |
| Toque emulado | 310 / 323 | 164 / 174 |

No toque, a página inteira passou de 543 para 164 ms. A pior amostra de depois ficou abaixo da melhor de antes nas três entradas. Mouse e teclado cumprem a meta. Reprodução ficou utilizável no mesmo tempo.

Reabrir pelo teclado foi de 92 para 105 ms na mediana. As amostras caem num quadro perto de 90 ou no seguinte, perto de 107, e 12 das 20 passaram de 100 ms, contra 8 antes. Com essa quantidade, isso não se distingue do acaso.

Seguem abertos trocar uma opção (cerca de 104 ms com o mouse, 101 pelo teclado e 161 no toque) e reabrir a página (139, 105 e 261 ms).

### Perfil e Conta

As linhas de #4841 continuam abertas. As medidas a seguir separam o que foi observado do que ainda precisa de outra experiência.

- **Ajustes e volta.** No trace de Você para Ajustes não houve pedido de rede. Entre apertar e o clique passaram 64–68 ms com mouse e 81–110 ms com toque simulado. O clique ocupou mais 8–15 e 52–56 ms, respectivamente. Na volta para Você houve de um a três pedidos. Antecipar arquivos de Ajustes não resolveria o primeiro trecho.
- **Conta, escolher perfil e abrir Você no celular simulado.** Em três aberturas da base, as medianas foram 161, 109 e 105 ms. Conta ainda carrega a página, a troca de perfil abre outro documento e a aba precisa aparecer marcada. Não foi isolado o custo de cada quadro. Nenhum desses caminhos foi alterado.
- **Menu do rosto no computador.** A primeira abertura carrega o painel e os rostos. A seguinte ainda posiciona o painel. O fechamento aqui exige que o painel suma. Só a opacidade dura 120 ms, acima da meta de 100 ms mesmo pelo teclado. Com o mouse há ainda 50 ms de pressão. Manter a duração atual até o Dono decidir se quer um fechamento mais curto. A medição do início do movimento não substitui esta.

A amostra não dá um novo veredito para o pior 1% dos quadros nem para o custo médio das animações.
