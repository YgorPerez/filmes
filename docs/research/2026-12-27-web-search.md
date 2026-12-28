# Finder na web: busca e resultados ([#4434](https://github.com/YgorPerez/filmes/issues/4434))

**A letra digitada aparece rápido nos dois perfis: 26 ms na mediana e no máximo 66 ms. O que atrasa é tocar.** No celular emulado, pôr o foco na caixa, limpar, abrir e fechar um título passam de 100 ms em todas as amostras. A primeira abertura de um título é o pior caso, com mediana de 2,1 s no celular e perto de 450 ms no computador.

Este documento só mede. Nada do site mudou. Os consertos ficam em [#4698](https://github.com/YgorPerez/filmes/issues/4698).

## O que foi medido

A mesma Conta e os mesmos perfis do [#4426](2026-12-27-web-first-command.md): Ryzen 7 250, Chrome 159.0.8154.112 headless pelo Playwright 1.64, Node 24.21, saída virtual sem tela física. O build é o de produção de `06bc02901`, com gzip como no Nginx. As mudanças do [#4431](https://github.com/YgorPerez/filmes/issues/4431), que entraram depois no ramo do spec, não estão nele. Cada título tem um pôster próprio, servido na máquina sob o nome do TMDB, como no [#4428](2026-12-27-web-shelf-navigation.md). O contexto do Chrome é novo a cada abertura, sem cache e sem service worker.

| Perfil                                      | Janela           | Rede e CPU                               | Entrada         |
| ------------------------------------------- | ---------------- | ---------------------------------------- | --------------- |
| Computador                                  | 1280 × 720, 1x   | 40 ms, 10 Mbps, CPU sem redução          | mouse e teclado |
| Celular **emulado** (Pixel 7 do Playwright) | 412 × 839, 2,625 | 150 ms, 1,6 Mbps, CPU 4 vezes mais lenta | toque           |

O celular emulado não prova o que um aparelho físico faz. O teclado físico não se aplica a ele, e o toque não se aplica ao computador. No celular, o texto entra pelo comando de inserir texto do Chrome, no lugar do teclado virtual. Essa entrada não inclui o tempo do teclado do aparelho.

Cada abertura começa em Explorar com a página pronta e faz o mesmo caminho:

1. Põe o foco na caixa.
2. Digita "farpl", uma tecla a cada 120 ms, que não acha nada.
3. Apaga duas letras e corrige para "farol", que acha um título ou dois.
4. Limpa a caixa, pelo × ou por Esc.
5. Digita "casa", que acha seis títulos, e aperta Enter.
6. Abre um resultado, volta à busca, abre outro e volta. Volta pelo × da ficha ou por Esc.

**Início do tempo:** o evento `pointerdown` ou `keydown`. Para o texto do celular, o `beforeinput`. Mouse e toque ficam 50 ms abaixados, e esses 50 ms estão nos números.

**Resposta certa:**

- foco: a caixa tem o foco;
- letra, correção e limpar: a caixa mostra o texto pedido, ou o de uma tecla posterior;
- Enter: o texto está na caixa, e no lugar da lista antiga há os esqueletos ou os títulos dessa busca;
- abrir: a ficha está à vista com o nome do título pedido;
- fechar: a ficha saiu, com o mesmo texto e os mesmos títulos embaixo.

Foram 20 aberturas por entrada, em cinco rodadas que alternaram os perfis. Nenhuma amostra saiu da conta.

## Resposta ao comando

Tempos em ms. Nenhum comando ficou sem resposta nem teve a resposta errada.

| Perfil e entrada    | Comando                   | Até 100    | p50 / p95 / pior      | Maior tempo sem quadro | Meta        |
| ------------------- | ------------------------- | ---------- | --------------------- | ---------------------: | ----------- |
| Computador, mouse   | foco, o primeiro comando  | 20 de 20   | 31 / 32 / 32          |                     19 | cumprida    |
| Computador, mouse   | limpar                    | 9 de 20    | 115 / 135 / 229       |                     99 | parcial     |
| Computador, mouse   | abrir, primeira vez       | 0 de 20    | 481 / 763 / 880       |                    115 | aberta      |
| Computador, mouse   | abrir outro               | 0 de 20    | 166 / 171 / 172       |                     34 | aberta      |
| Computador, mouse   | fechar                    | 39 de 40   | 82 / 86 / 112         |                     35 | cumprida    |
| Computador, teclado | foco, o primeiro comando  | 20 de 20   | 28 / 37 / 39          |                     33 | cumprida    |
| Computador, teclado | letra                     | 440 de 440 | 25 / 33 / 44          |                     34 | cumprida    |
| Computador, teclado | apagar                    | 80 de 80   | 25 / 33 / 34          |                     33 | cumprida    |
| Computador, teclado | limpar                    | 20 de 20   | 23 / 26 / 30          |                     16 | cumprida    |
| Computador, teclado | Enter                     | 39 de 40   | 43 / 51 / 103         |                     73 | cumprida    |
| Computador, teclado | abrir, primeira vez       | 0 de 20    | 417 / 454 / 464       |                     73 | aberta      |
| Computador, teclado | abrir outro               | 19 de 20   | 80 / 95 / 100         |                     36 | cumprida    |
| Computador, teclado | fechar                    | 40 de 40   | 26 / 35 / 38          |                     19 | cumprida    |
| Celular, toque      | foco, o primeiro comando  | 0 de 20    | 283 / 442 / 461       |                    356 | aberta      |
| Celular, texto      | letra                     | 220 de 220 | 26 / 45 / 66          |                     41 | cumprida \* |
| Celular, texto      | apagar                    | 40 de 40   | 28 / 32 / 35          |                     24 | cumprida \* |
| Celular, texto      | Enter (a tecla de buscar) | 17 de 20   | 77 / 104 / 105        |                     96 | parcial     |
| Celular, toque      | limpar                    | 0 de 20    | 220 / 385 / 445       |                    273 | aberta      |
| Celular, toque      | abrir, primeira vez       | 0 de 20    | 2.138 / 2.284 / 2.430 |                    223 | aberta      |
| Celular, toque      | abrir outro               | 0 de 20    | 357 / 408 / 418       |                    104 | aberta      |
| Celular, toque      | fechar                    | 0 de 40    | 134 / 168 / 201       |                    102 | aberta      |

\* Só no celular emulado. Num aparelho físico, continua aberta.

O texto do computador é sempre do teclado, e as aberturas com mouse também entram nessas linhas. Pelo teclado, o resultado já tinha o foco antes do Enter, e o site adianta a leitura do título ao recebê-lo. O mouse chega ao cartão logo antes de apertar. Parte da diferença entre os dois ao abrir vem daí.

A ficha aparece antes do nome. Na primeira vez, ela entra na tela em 398 ms com o mouse, 350 com o teclado e 1.792 no celular (medianas). Nas seguintes, em 99, 40 e 168 ms.

## Resultados e espera da rede

Da última tecla até os títulos, em ms (p50 / p95 / pior). A busca sem Enter espera 300 ms de pausa antes de pedir, de propósito.

| Perfil     | Busca         | Pedido enviado  | Rede e servidor | Da rede à tela | Títulos no lugar | Pôsteres prontos |
| ---------- | ------------- | --------------- | --------------- | -------------- | ---------------- | ---------------- |
| Computador | com resultado | 305 / 317 / 320 | 44 / 55 / 116   | 28 / 36 / 73   | 377 / 409 / 506  | 446 / 484 / 576  |
| Computador | sem resultado | 312 / 326 / 340 | 44 / 49 / 129   | 24 / 34 / 46   | 381 / 404 / 496  | não se aplica    |
| Computador | com Enter     | 11 / 19 / 38    | 44 / 49 / 221   | 36 / 39 / 40   | 92 / 100 / 297   | 192 / 218 / 403  |
| Celular    | com resultado | 328 / 345 / 345 | 163 / 166 / 166 | 49 / 83 / 84   | 536 / 590 / 593  | 806 / 850 / 865  |
| Celular    | sem resultado | 357 / 401 / 408 | 164 / 166 / 169 | 39 / 80 / 120  | 561 / 644 / 658  | não se aplica    |
| Celular    | com Enter     | 25 / 32 / 34    | 164 / 167 / 167 | 59 / 83 / 111  | 246 / 276 / 307  | 718 / 748 / 790  |

Limpar mostra a lista inteira de novo, sem pedir nada à rede. Pelo ×, ela volta junto com a caixa vazia. Por Esc, vem depois da pausa: 333 / 379 / 429 ms.

Nenhum cartão mostrou o pôster de outro título. Em toda busca com resultado, algum cartão apareceu antes do pôster dele.

**Resposta atrasada.** O teste "to an older text never takes the place of the latest results" segura a resposta de "casa", busca "farol" e só então solta a primeira. Os títulos, o texto e o endereço continuam os de "farol", nos dois perfis. O teste passou já na primeira vez: o site não tinha esse defeito.

## Trabalho dos quadros

Oito aberturas por entrada, com o trace do Chrome. O custo de um quadro é todo o tempo da thread principal desde o anterior, scripts e medidor inclusos. **É uma medida parcial:** composição, rasterização e GPU ficam de fora, o Chrome desenha por software e a cadência vem de uma saída virtual. Nenhuma das duas metas de cadência fica provada por ela, nem onde o número está dentro. Gravar o trace também encarece o quadro, sobretudo no celular (#4426), e por isso os números do celular tendem ao exagero.

| Perfil e entrada    | Trecho                   | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ------------------------ | ------: | ----------------: | -------------------: |
| Computador, mouse   | a ficha desliza ao abrir |     144 |              3,79 |       32 (2 quadros) |
| Computador, teclado | a ficha desliza ao abrir |     142 |              4,22 |       45 (2 quadros) |
| Computador, mouse   | da caixa até os títulos  |     530 |              3,39 |       30 (6 quadros) |
| Computador, teclado | da caixa até os títulos  |     650 |              2,66 |       22 (7 quadros) |
| Celular, toque      | a ficha desliza ao abrir |     135 |             14,40 |      236 (2 quadros) |
| Celular, toque      | da caixa até os títulos  |     762 |             13,42 |      205 (8 quadros) |

O único movimento longo do fluxo é a ficha que desliza ao abrir. Ao fechar, ela some de uma vez. O trecho "da caixa até os títulos" vai de cada comando na caixa até os títulos, e inclui quadros parados à espera da rede, que baixam a média.

## Relógio, carga e incerteza

A página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms), e não diz quando a tela física mudaria. O pedido à rede é o do `PerformanceResourceTiming`, no mesmo relógio. O medidor custou 0,17 ms por quadro no computador e 0,63 no celular.

Outros agentes usavam a máquina ao mesmo tempo. Cada rodada esperou até um minuto pela CPU abaixo de 25% de uso e seguiu mesmo sem isso. A primeira do computador começou com 90%. A carga foi de 5,3 a 26,5, com mediana de 11,8, em 16 threads.

| Rodada | Perfil     | CPU antes / depois | Carga antes / depois |
| ------ | ---------- | ------------------ | -------------------- |
| 1      | computador | 90% / 9%           | 20,9 / 14,7          |
| 1      | celular    | 20% / 57%          | 13,9 / 9,4           |
| 2      | celular    | 27% / 59%          | 10,5 / 6,3           |
| 2      | computador | 23% / 39%          | 5,2 / 6,2            |
| 3      | computador | 24% / 29%          | 6,7 / 10,2           |
| 3      | celular    | 17% / 28%          | 11,9 / 12,0          |
| 4      | celular    | 43% / 16%          | 12,1 / 11,7          |
| 4      | computador | 12% / 66%          | 11,7 / 12,0          |
| 5      | computador | 8% / 4%            | 11,3 / 14,4          |
| 5      | celular    | 10% / 4%           | 14,4 / 12,3          |

A carga pesa mais onde o número está perto de 100 ms. A mediana de limpar com o mouse foi de 82 a 129 ms conforme a rodada, e a do Enter no celular, de 61 a 101. Esses dois não se decidem sem uma máquina livre. A de tocar na caixa no celular foi de 213 a 375 ms, e a de abrir outro título, de 336 a 405. As duas passam da meta em todas as rodadas.

## Pistas, sem teste

- **Limpar pelo ×** muda a caixa e a lista inteira na mesma atualização (`clear` em `frontend/src/ui/gallery.tsx`). Esc esvazia a caixa em 23 ms e deixa a lista para depois da pausa. A diferença aponta para o custo de desenhar a lista.
- **Primeira abertura de um título:** a ficha e o diálogo chegam por `lazy` e `onDemand` (`GalleryFilmSheet` em `gallery.tsx`, `frontend/src/ui/ds/sheet.tsx`). A segunda abertura, com o código já na página, leva de 80 a 357 ms na mediana. O #4428 também achou uma espera do `Suspense` de até 300 ms em outro lugar.
- **Nome na ficha:** até a leitura do título chegar, ela mostra um esqueleto, embora o cartão já saiba o nome.
- **Foco no celular:** até 356 ms sem quadro no primeiro toque. A causa não foi vista.
- **Pausa de 300 ms** (`TYPE_DELAY`): é a maior parte da espera de uma busca sem Enter.

## O que falta

- Todas as linhas abertas e parciais acima, em [#4698](https://github.com/YgorPerez/filmes/issues/4698).
- Aparelho físico, teclado virtual, GPU e cadência exibida. Nada aqui os mede.
- Listas longas de resultados: a fixture acha no máximo seis títulos por busca.

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=search-results.e2e.ts E2E_SEARCH_OUT=/tmp/search-results.jsonl
E2E_SEARCH_LAUNCHES=4 pnpm exec playwright test --workers=1 -g "the time of"
node scripts/search-report.ts /tmp/search-results.jsonl
```

- `E2E_SEARCH_TRACE=1` grava o trace, para o trabalho dos quadros. Os tempos vêm só das aberturas sem ele.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_SEARCH_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.
