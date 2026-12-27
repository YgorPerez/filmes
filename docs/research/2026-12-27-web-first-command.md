# Finder na web · Primeiro comando ([#4426](https://github.com/YgorPerez/filmes/issues/4426))

**Uma aba tocada antes de a página hidratar agora é marcada na hora.** No perfil de celular, a resposta mediana caiu de 357 para 142 ms na abertura fria e de 360 para 143 ms na volta. No computador, com o mouse, caiu de 126 para 98 ms na abertura fria. A meta de 100 ms em 95% dos comandos continua aberta no celular e no mouse. Só as abas pelo teclado a cumprem.

## O que foi medido

Uma máquina Linux 7.0 com Ryzen 7 250 e 28 GB, Chrome 159.0.8154.112 headless pelo Playwright 1.64, Node 24.21, saída virtual sem tela física. O build de produção de `f2155129e` (base) contra o mesmo com a mudança. Fixture do motor, Conta do Bruno, cópia local, respostas com gzip como no Nginx. Os trailers do YouTube ficam bloqueados.

| Perfil                                      | Janela           | Rede e CPU (perfis do Lighthouse)        | Entrada         |
| ------------------------------------------- | ---------------- | ---------------------------------------- | --------------- |
| Computador                                  | 1280 × 720, 1x   | 40 ms, 10 Mbps, CPU sem redução          | mouse e teclado |
| Celular **emulado** (Pixel 7 do Playwright) | 412 × 839, 2,625 | 150 ms, 1,6 Mbps, CPU 4 vezes mais lenta | toque           |

O celular emulado compara versões. Não prova o que um aparelho físico faz. O teclado não se aplica a ele, e o toque não se aplica ao computador.

- **Abertura fria:** contexto novo do Chrome, sem cache nem service worker. **Volta:** outra aba no mesmo contexto, com os dois. O `sessionStorage` é da aba, então a introdução toca nas duas.
- **Comando cedo:** logo depois da primeira pintura, com a introdução ainda na tela. **Comando pronto:** com a página hidratada, a introdução encerrada e as imagens da janela carregadas.
- **Resposta certa:** a aba pedida tem a aparência da atual, e nenhuma outra a tem. O primeiro comando alterna entre Explorar e Sessões.
- **Início do tempo:** o `timeStamp` do `pointerdown` ou do `keydown`. Mouse e toque ficam 50 ms abaixados, e o clique só existe ao soltar. Esses 50 ms estão em todos os números.
- **Fim do tempo:** o começo do quadro seguinte ao que desenhou a resposta, o maior dos dois limites que a página conhece. A distância entre eles teve mediana de 6 ms e p95 de 19 ms.

As versões se alternaram em ABBA por 20 rodadas de duas aberturas por tipo. Cada rodada esperou a CPU abaixo de 25% de uso, mas outras sessões começaram trabalho durante algumas. Nenhuma amostra saiu da conta. Os dois piores tempos da versão nova (998 e 918 ms) são da rodada 10, que terminou com a CPU a 52%.

## Primeiro comando

Vinte aberturas por linha. Tempos em ms. Nenhum comando de aba ficou sem resposta, e nenhum foi ouvido duas vezes em 1.440.

| Perfil e entrada    | Momento | Abertura | Base: até 100 / p50 / p95 / pior | Nova: até 100 / p50 / p95 / pior |
| ------------------- | ------- | -------- | -------------------------------- | -------------------------------- |
| Celular, toque      | cedo    | fria     | 0 / 357 / 585 / 744              | **0 / 142 / 229 / 319**          |
| Celular, toque      | cedo    | volta    | 0 / 360 / 664 / 727              | **0 / 143 / 168 / 853**          |
| Celular, toque      | pronto  | fria     | 0 / 240 / 341 / 496              | 0 / 203 / 388 / 998              |
| Celular, toque      | pronto  | volta    | 0 / 183 / 384 / 530              | 0 / 183 / 365 / 918              |
| Computador, mouse   | cedo    | fria     | 5 / 126 / 173 / 173              | **13 / 98 / 119 / 148**          |
| Computador, mouse   | cedo    | volta    | 17 / 88 / 103 / 109              | 16 / 83 / 109 / 170              |
| Computador, mouse   | pronto  | fria     | 17 / 84 / 110 / 150              | 17 / 84 / 115 / 136              |
| Computador, mouse   | pronto  | volta    | 17 / 83 / 136 / 149              | 16 / 81 / 112 / 113              |
| Computador, teclado | cedo    | fria     | 18 / 80 / 111 / 172              | **19 / 43 / 94 / 101**           |
| Computador, teclado | cedo    | volta    | 20 / 34 / 49 / 57                | 20 / 33 / 57 / 68                |
| Computador, teclado | pronto  | fria     | 20 / 31 / 43 / 91                | 20 / 29 / 47 / 49                |
| Computador, teclado | pronto  | volta    | 20 / 32 / 50 / 85                | 20 / 33 / 61 / 87                |

A mudança só age no comando cedo. No computador, a volta já estava hidratada nas 48 aberturas de cada versão, e as linhas de comando pronto conferem que nada piorou. Contado do clique, o toque cedo foi de 258 para 46 ms na mediana.

**Menus.** Um ensaio menor, com duas aberturas por linha e só na versão nova, pediu o ⋯ de um cartão no celular e o menu do perfil no computador. O menu pressionado antes da hidratação se perdeu nas duas aberturas frias do celular e em uma das duas do teclado. Hidratado, abriu em 461 a 574 ms no celular e em 56 a 128 ms no computador.

## Abertura

Medianas em ms desde o começo da navegação, na versão nova (p95 entre parênteses). A diferença para a base ficou dentro da variação entre rodadas.

| Perfil     | Abertura | Primeira pintura | Tela pronta para uso | Imagens da janela |
| ---------- | -------- | ---------------: | -------------------: | ----------------: |
| Computador | fria     |              204 |        1.204 (1.326) |     1.204 (1.327) |
| Computador | volta    |               92 |        1.090 (1.217) |     1.090 (1.217) |
| Celular    | fria     |              856 |        2.097 (2.435) |     2.098 (2.436) |
| Celular    | volta    |              220 |        1.206 (1.714) |     1.207 (1.715) |

A introdução dura cerca de um segundo e segura a "tela pronta". Um toque a encerra e chega à página.

## Trabalho dos quadros

Os quadros da introdução, o único movimento da abertura, em 16 aberturas do computador e 8 do celular por versão. O custo de um quadro é todo o tempo da thread principal desde o anterior, scripts inclusos, pelo trace do Chrome. **É uma medida parcial:** composição, rasterização e GPU ficam de fora, o Chrome headless desenha por software, e a cadência vem de uma saída virtual.

| Perfil     | Abertura | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) | Maior tempo sem quadro |
| ---------- | -------- | ------: | ----------------: | -------------------: | ---------------------: |
| Computador | fria     |     472 |              3,75 |       39 (5 quadros) |                     83 |
| Computador | volta    |     466 |              3,45 |       44 (5 quadros) |                     86 |
| Celular    | fria     |     249 |             11,56 |      177 (3 quadros) |                    167 |
| Celular    | volta    |     179 |             17,53 |      187 (2 quadros) |                    107 |

## Relógio e incerteza

Um `performance.mark` aparece no trace e na página, e alinha os dois relógios. As capturas que o próprio Chrome grava no trace mostram quando a região da aba mudou, sem passar pelo código da página. Elas mudaram, em relação ao tempo contado, com mediana de −27 e −21 ms no celular e de +5 e +4 ms no teclado (base e nova). O p95 do teclado foi de +91 ms, e o pior, de +177 ms, porque o Chrome não grava uma captura por quadro. A conta da página, portanto, tende a exagerar a demora no celular e pode ficar curta em um quadro no teclado. O mouse não entra: passar sobre a aba já a muda.

Gravar o trace custou pouco no computador (mediana de 82 para 85 ms com o mouse e de 30 para 31 no teclado) e muito no celular (179 para 236 ms). Por isso os tempos de resposta vêm só das aberturas sem trace.

Um exemplo, no celular, abertura fria: pintura em 892 ms, pronta em 2.257 ms. Pressionada em 0, o clique chega em 145 ms, a captura muda em 206 ms e a página conta 226 ms.

## A causa e o conserto

Antes da hidratação, um link funciona pelo navegador: ele carrega a página inteira, e a barra antiga ficava igual até ela chegar. Um script de cerca de 500 bytes no documento marca a aba no clique (`frontend/src/ui/early-press-script.ts`). Na volta, o React já ouve os cliques sem ter hidratado a aba, e os interrompe. O script ouve antes dele e só marca o que o router não assumiu.

O [Angular grava os eventos antes da hidratação e os repete depois](https://angular.dev/api/platform-browser/withEventReplay). Para os links não é preciso, pois o navegador já os segue. Para os menus, repetir abriria o menu segundos depois do toque, sem cumprir a meta. O guia do [INP](https://web.dev/articles/optimize-inp) divide a resposta em espera, processamento e apresentação, e é a divisão usada abaixo.

O custo de manter é um script embutido, um atributo e as classes da barra que o desenham. `aria-current` continua com a página aberta.

## O que falta

- **Menus antes da hidratação se perdem.** Hidratar antes, ou abrir sem script, é uma decisão à parte.
- **Celular com a página pronta.** Num trace, trocar para Sessões recalculou o estilo de 999 elementos em 83 ms, por causa do tema claro, e voltar ao Início ocupou 212 ms no clique. É a linha "Menu and page transitions", em [#4431](https://github.com/YgorPerez/filmes/issues/4431).
- **Comandos seguintes perdidos.** Entre 0 e 4 de 60 por linha no computador, nas duas versões. O registro dos eventos mostra a tecla ou o botão abaixado sem clique depois. A hipótese é que a troca de página refaz a barra no meio do comando.
- **Aparelho físico, GPU e cadência exibida.** Nada aqui os mede.

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=first-command.e2e.ts E2E_COMMAND_OUT=/tmp/first-command.jsonl
E2E_COMMAND_SAMPLES=2 E2E_COMMAND_BUILD=nova pnpm exec playwright test --workers=1 -g "the time of"
node scripts/command-report.ts /tmp/first-command.jsonl
```

- `E2E_COMMAND_TRACE=1` grava o trace e as capturas, para os quadros e a conferência do relógio.
- `E2E_COMMAND_ASK=menu` pede o menu no lugar da aba.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_COMMAND_BUILD`.
- O arquivo só tem tempos da fixture, sem imagens. Não o commite.
