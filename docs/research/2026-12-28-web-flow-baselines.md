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
