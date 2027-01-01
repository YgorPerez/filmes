# Finder na web: busca e resultados ([#4434](https://github.com/YgorPerez/filmes/issues/4434))

**A letra digitada aparece rápido nos dois perfis: 26 ms na mediana e no máximo 66 ms. O que atrasa é tocar.** No celular emulado, pôr o foco na caixa, limpar, abrir e fechar um título passam de 100 ms em todas as amostras. A primeira abertura de um título é o pior caso, com mediana de 2,1 s no celular e perto de 450 ms no computador.

As seções até "Pistas" são a medida do #4434, antes de qualquer conserto. O que o [#4698](https://github.com/YgorPerez/filmes/issues/4698) mudou, com a medida nova, está em [Depois do #4698](#depois-do-4698).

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

## Pistas do #4434

O #4698 testou estas pistas. O resultado está na seção seguinte.

- **Limpar pelo ×** muda a caixa e a lista inteira na mesma atualização (`clear` em `frontend/src/ui/gallery.tsx`). Esc esvazia a caixa em 23 ms e deixa a lista para depois da pausa. A diferença aponta para o custo de desenhar a lista.
- **Primeira abertura de um título:** a ficha e o diálogo chegam por `lazy` e `onDemand` (`GalleryFilmSheet` em `gallery.tsx`, `frontend/src/ui/ds/sheet.tsx`). A segunda abertura, com o código já na página, leva de 80 a 357 ms na mediana. O #4428 também achou uma espera do `Suspense` de até 300 ms em outro lugar.
- **Nome na ficha:** até a leitura do título chegar, ela mostra um esqueleto, embora o cartão já saiba o nome.
- **Foco no celular:** até 356 ms sem quadro no primeiro toque. A causa não foi vista.
- **Pausa de 300 ms** (`TYPE_DELAY`): é a maior parte da espera de uma busca sem Enter.

## Depois do #4698

**Abrir um título pela primeira vez caiu de 2.203 para 193 ms no celular emulado e de 533 para 89 ms com o mouse.** Limpar pelo × e abrir outro título também melhoraram nos dois perfis. O computador cumpre a meta em todos os comandos. No celular, tocar na caixa, limpar, abrir e fechar continuam acima de 100 ms na maioria das amostras.

### O que atrasava e o que mudou

- **Primeira abertura.** O toque esperava cerca de 420 KB (gzip) de código em 13 arquivos, e só depois lia o título. O cartão ainda adiantava a página inteira do título, que a ficha não usa. Agora a parte leve da ficha vem quando a caixa recebe o foco, e a página do título, com o player, vem quando os resultados estão na tela há 500 ms. Apertar o cartão, ou parar nele por 50 ms, adianta a leitura do título (`frontend/src/ui/title-ahead.ts`).
- **Nome na ficha.** A ficha abre com o nome que o cartão já sabe, no lugar da barra do esqueleto. Isso muda a tela enquanto o título carrega.
- **Deslize da ficha.** Com o código adiantado, a página do título chegava no meio do deslize e travava um quadro. O `useDeferredValue` em `film-sheet.tsx` deixa o React desenhá-la em partes. Em 8 aberturas de cada versão no celular, o pior 1% caiu de 122 para 28 ms.
- **Limpar pelo ×.** A caixa e a lista inteira mudavam na mesma atualização. Agora a caixa esvazia primeiro, e a lista vem depois que ela aparece.
- **Primeiro toque no celular (sem conserto).** O toque chega durante a hidratação da página. O React executa parte desse trabalho de forma síncrona antes de responder.
- **Fechar no celular (sem conserto).** Voltar no histórico custa cerca de 1 ms. O redesenho leva perto de 28 ms, 12 deles no `focus()`, que força o layout. O resto é o toque abaixado e o atraso do toque emulado.

A pausa de 300 ms da digitação não mudou, por decisão do Dono.

### Resposta ao comando

"Antes" é `b943830bb`, a base do ramo. As duas versões foram medidas em rodadas alternadas, com 10 aberturas por entrada e 20 fechamentos. Tempos em ms, p50 / p95 / pior. Com 10 amostras, o p95 é a pior delas. Os números de "antes" diferem dos do #4434 porque o build e a carga da máquina são outros.

| Perfil e entrada    | Comando                  | Antes                 | Depois          | Até 100, depois | Meta        |
| ------------------- | ------------------------ | --------------------- | --------------- | --------------- | ----------- |
| Celular, toque      | foco, o primeiro comando | 228 / 457 / 457       | 216 / 258 / 258 | 0 de 10         | aberta      |
| Celular, toque      | limpar                   | 233 / 297 / 297       | 173 / 208 / 208 | 4 de 10         | parcial     |
| Celular, toque      | abrir, primeira vez      | 2.203 / 2.256 / 2.256 | 193 / 218 / 218 | 0 de 10         | parcial     |
| Celular, toque      | abrir outro              | 356 / 429 / 429       | 143 / 169 / 169 | 0 de 10         | parcial     |
| Celular, toque      | fechar                   | 118 / 154 / 171       | 114 / 130 / 136 | 0 de 20         | aberta      |
| Celular, texto      | Enter                    | 80 / 161 / 161        | 56 / 63 / 63    | 10 de 10        | cumprida \* |
| Celular, texto      | letra                    | 20 / 29 / 50          | 17 / 27 / 29    | 110 de 110      | cumprida \* |
| Celular, texto      | apagar                   | 14 / 20 / 28          | 12 / 17 / 19    | 20 de 20        | cumprida \* |
| Computador, mouse   | foco                     | 13 / 14 / 14          | 14 / 14 / 14    | 10 de 10        | cumprida    |
| Computador, mouse   | limpar                   | 91 / 118 / 118        | 68 / 76 / 76    | 10 de 10        | cumprida    |
| Computador, mouse   | abrir, primeira vez      | 533 / 687 / 687       | 89 / 96 / 96    | 10 de 10        | cumprida    |
| Computador, mouse   | abrir outro              | 189 / 199 / 199       | 86 / 91 / 91    | 10 de 10        | cumprida    |
| Computador, mouse   | fechar                   | 73 / 83 / 89          | 75 / 81 / 83    | 20 de 20        | cumprida    |
| Computador, teclado | foco                     | 18 / 23 / 23          | 16 / 19 / 19    | 10 de 10        | cumprida    |
| Computador, teclado | letra                    | 11 / 15 / 69          | 12 / 15 / 406   | 219 de 220      | cumprida    |
| Computador, teclado | apagar                   | 13 / 15 / 16          | 12 / 15 / 16    | 40 de 40        | cumprida    |
| Computador, teclado | limpar                   | 10 / 15 / 15          | 10 / 12 / 12    | 10 de 10        | cumprida    |
| Computador, teclado | Enter                    | 21 / 24 / 792         | 19 / 21 / 22    | 20 de 20        | cumprida    |
| Computador, teclado | abrir, primeira vez      | 473 / 490 / 490       | 35 / 38 / 38    | 10 de 10        | cumprida    |
| Computador, teclado | abrir outro              | 80 / 103 / 103        | 24 / 27 / 27    | 10 de 10        | cumprida    |
| Computador, teclado | fechar                   | 11 / 20 / 26          | 13 / 23 / 24    | 20 de 20        | cumprida    |

\* Só no celular emulado.

Abrir com o mouse cumpre por pouco. Numa medida com a máquina ocupada (CPU em 100% em alguns momentos), a mediana passou de 100 ms.

Limpar no celular variou entre as medidas: a mediana foi de 84 ms numa versão anterior, com o mesmo código do ×, e de 173 nesta.

Uma letra ou um Enter às vezes demora de 137 a 790 ms no computador. Aconteceu nas duas versões e em medidas diferentes, e a causa não foi vista.

### Resultados, abertura da página e peso

- **Títulos no lugar, da última tecla.** Sem piora nas buscas sem Enter: no celular, 554 ms antes e 555 depois; na busca sem resultado, 571 e 566; no computador, 384 nas duas.
- **Pôsteres depois do Enter, no celular: piora.** De 727 para 897 ms na mediana, e os títulos, de 249 para 270. O aumento dos pôsteres se repetiu em duas medidas. A causa provável é a página do título ainda estar baixando quando a busca nova começa. No computador não mudou.
- **Lista inteira depois do ×.** 233 ms antes e 199 depois no celular, 91 nas duas no computador.
- **Abertura de Explorar** (8 por versão, medianas). A caixa responde em 3.155 ms antes e 3.153 depois no celular, 674 e 684 no computador. A primeira pintura foi de 824 a 812 ms no celular e de 236 a 232 no computador.
- **Tocar num cartão logo ao abrir, sem busca.** O nome aparece em 2.961 ms antes e 1.180 depois no celular, 670 e 388 no computador. A página inteira aparece em 2.961 e 2.695 no celular, 670 e 534 no computador. Os tempos contam do começo da navegação.
- **Peso.** O JavaScript total cresceu cerca de 2 KB (gzip), num arquivo a mais, e `scripts/bundle-budget.ts` passa. O total está 2,9% acima do teto registrado, numa folga de 3% que já estava quase toda gasta. Quem põe o foco na caixa baixa agora 158 KB, mesmo sem abrir um título.
- **Ir até Explorar pelo menu** baixa 58.597 bytes de JavaScript, contra 57.445 antes. Passava 539 bytes do limite de `.github/network-budget.json`, e o teto subiu de 56.367 para 56.900, o mínimo que o aceita.

Nenhum cartão mostrou o pôster de outro título.

### Trabalho dos quadros

Oito aberturas por entrada, com o trace. Continua uma medida parcial, pelos motivos da seção do #4434. Média / pior 1%, em ms.

| Perfil e entrada    | Trecho                   | Antes      | Depois      | Meta da média | Meta do pior 1% |
| ------------------- | ------------------------ | ---------- | ----------- | ------------- | --------------- |
| Computador, mouse   | a ficha desliza ao abrir | 1,60 / 33  | 0,89 / 9,71 | cumprida      | cumprida        |
| Computador, teclado | a ficha desliza ao abrir | 1,97 / 36  | 1,51 / 16,5 | cumprida      | cumprida        |
| Computador, mouse   | da caixa até os títulos  | 1,58 / 24  | 1,52 / 22   | cumprida      | aberta          |
| Computador, teclado | da caixa até os títulos  | 1,32 / 20  | 1,36 / 21   | cumprida      | aberta          |
| Celular, toque      | a ficha desliza ao abrir | 4,21 / 45  | 3,62 / 25   | cumprida      | aberta          |
| Celular, toque      | da caixa até os títulos  | 7,19 / 131 | 6,55 / 115  | aberta        | aberta          |

### O que foi testado e saiu

- **Todo o código no foco da caixa:** a primeira busca ficou cerca de 70 ms mais lenta no celular.
- **Todo o código com os primeiros resultados:** os pôsteres atrasaram cerca de 500 ms.
- **Tudo num pacote só, 500 ms depois dos resultados:** a primeira abertura ainda levava 1,7 s.
- **Nada no foco:** a primeira abertura levou 483 ms, contra 194.
- **Esperar 300 ms depois do foco:** não melhorou nada.
- **`memo` nos cartões:** sem ganho que se medisse.
- **Hidratar os resultados numa fronteira própria:** o primeiro toque foi de 217 para 211 ms em 15 aberturas, e os cartões responderam cerca de 67 ms mais tarde.
- **A leitura do título no arquivo de Explorar:** somava quase 10 KB a cada ida a Explorar.
- **Fechar na tela antes de voltar no histórico:** não foi construído, porque o trace mostra 1 ms a ganhar.

### Carga da máquina

A mesma máquina, dividida com outros agentes. No Windows o `loadavg` do Node é sempre zero, e por isso cada rodada anotou o uso da CPU. Nas tabelas desta seção, a mediana durante a medida foi de 2% a 9%, e o máximo, de 19%. A regra era repetir toda rodada que passasse de 50%, nas duas versões, e nenhuma passou. A medida anterior, com picos de até 100%, foi refeita inteira por isso. Nela os ganhos aparecem do mesmo jeito, com tempos maiores nas duas versões.

## O que falta

- As linhas abertas e parciais da seção anterior, em [#4913](https://github.com/YgorPerez/filmes/issues/4913).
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

## Investigação do [#4913](https://github.com/YgorPerez/filmes/issues/4913) · 28/12/2026

**A página do título disputa a rede com os pôsteres.** A busca por “farol” encontra um título. Mesmo depois de limpar a caixa, os arquivos pedidos por esse resultado continuam vindo durante a busca por “casa”. Adiar o pedido ajudou os pôsteres, mas custou mais de um segundo na primeira ficha completa.

Medi no build de produção de `fdc4cd036`, com o mesmo roteiro, rede e CPU acima, Chrome headless e só a fixture. Cada letra de uma sequência abaixo é uma abertura em contexto novo. Alternei a constante `FOUND_REST` do módulo servido, mantendo o resto do build, inclusive a compressão. A máquina estava compartilhada e mais lenta que no #4698. Não registrei a carga por rodada. Só comparo alternativas intercaladas aqui, sem atribuir a diferença para o #4698 a uma mudança no site.

### Pôsteres depois do Enter · parcial

A é a espera atual de 500 ms e B, 950 ms. Em ABBA ABBA, as medianas do Enter aos títulos foram 379 e 407 ms, e até os pôsteres, **950 e 858 ms**. Nenhuma troca de imagem entre títulos. A referência de 727 ms segue aberta.

Antes do primeiro toque num cartão, consultei `performance.getEntriesByType('resource')` e comparei o intervalo de cada arquivo do título com o do primeiro pedido ao último pôster de “casa”. Em A, um dos arquivos da página ainda baixava em três das quatro aberturas. Os pôsteres levaram 573, 564 e 562 ms nessas três e 462 ms na outra. Em B, sem esse download simultâneo, levaram 467, 471, 468 e 456 ms.

Repeti ABBA esperando o primeiro `dialog [data-sheet-body] article` antes de fechar. Um `MutationObserver` marcou quando o artigo entrou no DOM, a partir do toque no cartão. É uma aproximação da ficha completa, sem medir pintura. O teste habitual pode fechar a ficha assim que o nome aparece no esqueleto.

| Espera | Pôsteres de “casa” desde Enter (ms) | Artigo desde o toque (ms) |
| ------ | ----------------------------------- | ------------------------- |
| 500 ms | 969 e 934                           | 1.133 e 1.245             |
| 950 ms | 863 e 840                           | 2.233 e 2.391             |

Testei ainda 250 ms em AEEA. Em E o arquivo começou 23 e 13 ms antes do fim do download de “farol”. Depois de Enter os pôsteres vieram em 4.479 e 1.578 ms, contra 992 e 956 ms em A. Só a espera pela resposta da busca em E levou 3.048 e 857 ms, contra 200 e 207 em A. A rodada não separa o efeito de antecipar o pedido da lentidão do servidor local. Não há ganho demonstrado para manter.

### Comandos e quadros

Em CDDC, C é o site atual e D acrescenta `contain: layout style` à grade e `touch-action: manipulation` ao formulário, aos links da grade e aos botões da ficha. A hipótese era reduzir o trabalho de layout ao mudar o foco e a espera do toque. Duas aberturas de cada por entrada, quatro fechamentos por versão. A amostra é exploratória. Nenhum dos cinco comandos ficou em 100 ms. A alternativa piorou o pior caso do × e o trabalho da busca, por isso saiu.

| Toque no celular       | C p50 / máximo (ms) | D p50 / máximo (ms) | Estado no site                |
| ---------------------- | ------------------- | ------------------- | ----------------------------- |
| Foco na caixa          | 434 / 759           | 267 / 564           | Aberta                        |
| Limpar                 | 137 / 367           | 123 / 548           | Parcial no #4698, aberta aqui |
| Abrir a primeira ficha | 430 / 755           | 335 / 427           | Parcial desde o #4698         |
| Abrir a segunda        | 269 / 369           | 254 / 268           | Parcial desde o #4698         |
| Fechar                 | 311 / 1.067         | 210 / 361           | Aberta                        |

Repeti CDDC com trace à parte. Média / pior 1% em ms, metas de 6,06 / 16,67 ms. Estado da média e do pior 1% em C, nessa amostra. Na animação, o pior 1% é um quadro por célula.

| Entrada | Trecho   | C          | D            | Média / pior 1%   |
| ------- | -------- | ---------- | ------------ | ----------------- |
| Mouse   | Busca    | 2,55 / 26  | 2,68 / 30    | Cumprida / aberta |
| Teclado | Busca    | 2,38 / 31  | 2,26 / 30    | Cumprida / aberta |
| Toque   | Busca    | 21 / 479   | 40 / 562     | Aberta / aberta   |
| Mouse   | Animação | 2,61 / 25  | 2,20 / 14,94 | Cumprida / aberta |
| Teclado | Animação | 3,70 / 36  | 3,15 / 30    | Cumprida / aberta |
| Toque   | Animação | 11,99 / 69 | 11,69 / 40   | Aberta / aberta   |

**Aparelho físico continua aberto.** O perfil móvel do Chrome não mede teclado virtual, GPU ou cadência na tela do aparelho. Nenhuma execução usou Android ou dados reais.

### Prioridade das imagens e devolução do foco · #4913

Repeti o roteiro com o build da investigação acima, Chrome 159.0.8154.113 headless, perfil móvel emulado e um contexto novo por abertura. Um proxy na própria máquina serviu a fixture e os JPEGs da mesma origem, com gzip para texto. Esperei o artigo da ficha antes de fechar. Compare só dentro de cada série, pois a origem das imagens mudou e a máquina era compartilhada. Uso o posto mais próximo, inclusive para a mediana.

- **Prioridade dos pôsteres, ACCA ACCA.** A é o site atual. Em C, o navegador recebeu `fetchpriority=high` para os seis pôsteres de “casa”, sem mudar a espera de 500 ms. Conferi a prioridade no DOM. Do Enter às imagens, em ms, A teve 930, 951, 964 e 934 e C teve 937, 854, 794 e 953. A mediana caiu de 934 para 854, mas C ganhou só dois dos quatro pares adjacentes. Do toque ao artigo da primeira ficha, a mediana subiu de 733 para 781 ms. Nenhuma imagem trocada. Não mantive a mudança.
- **Devolver o foco depois de desenhar, ADDA.** Em D, só para o link do resultado, agendei o `focus({ preventScroll: true })` para depois do próximo quadro, se o foco ainda estivesse no corpo da página. Confirmei duas devoluções adiadas por abertura e o foco na grade ao final. Nos quatro fechamentos por versão, a mediana foi de 142 para 134 ms, o pior de 155 para 200 ms e a mediana do clique à resposta de 47 para 53 ms. Nenhum fechamento em até 100 ms. Descartei a alternativa.

### Redmi Note 11 Pro · #4913 · 28/12/2026

**As cinco metas de 100 ms seguem abertas no aparelho.** No foco, o intervalo entre levantar o dedo e o navegador entregar o clique foi de 225 ms na mediana. Já na primeira ficha, mesmo contando só a partir do clique, foram 141 ms até aparecer o nome.

O keeper executou o pedido devq 48 no Chrome 159.0.8154.112. O 38 expirou no carregamento, sem amostra. Na primeira série do 48 a tela começou a apagar e um fechamento teve sequência de eventos inválida. Repetiu a série inteira com a tela acordada. Uso as 14 aberturas dessa repetição, com os 84 toques válidos. Na série inicial, as medianas da versão atual, na ordem da tabela, foram 365, 149, 250, 201 e 166 ms.

Usei o roteiro acima, com toques enviados pelo protocolo do Chrome no aparelho, sem reduzir a CPU. O pedido de soltar sai 50 ms depois de o Chrome confirmar o início do toque. O intervalo efetivo inclui a comunicação com a máquina. A digitação usou inserção de texto. Não medi o tempo de um dedo humano, a digitação no teclado virtual nem a apresentação física dos quadros.

O servidor local reproduziu as respostas gravadas do build da lane 19, só com a fixture, gzip e imagens sintéticas da mesma origem. Sem cache HTTP nem service worker, uma aba nova por abertura. Carreguei Explorar e toquei na caixa na rede local. A partir daí apliquei 150 ms e 1,6 Mbps. A reprodução tira o processamento do motor da conta. Pedidos sem gravação receberam 404, inclusive de manifesto, API e funções do servidor. Não identifiquei cada função ausente. A caixa, os seis resultados, suas imagens, os dois nomes nas fichas e o retorno à lista passaram na conferência. O artigo entrou no DOM antes de cada fechamento, sem garantia de que cada seção carregou. Esses tempos não são diretamente comparáveis aos 727 ms do perfil emulado.

Na versão atual (A), do início do toque à resposta, em ms. As três últimas colunas de tempo são medianas independentes. Medi o toque entre os carimbos de `pointerdown` e `pointerup`, a espera até o início do ouvinte de `click` em captura e o restante até o quadro de resposta da sonda. O último trecho inclui tratamento do evento e desenho. Fechar mede o primeiro recuo visível de pelo menos 2 px e exige a volta à mesma lista.

| Comando        | Até 100 ms | p50 / p95 / máximo | Toque | Até o clique | Após o clique | Meta   |
| -------------- | ---------- | ------------------ | ----- | ------------ | ------------- | ------ |
| Foco           | 0 de 6     | 366 / 372 / 372    | 95    | 225          | 45            | Aberta |
| Limpar         | 0 de 6     | 143 / 249 / 249    | 77    | 25           | 34            | Aberta |
| Primeira ficha | 0 de 6     | 250 / 276 / 276    | 88    | 20           | 141           | Aberta |
| Outra ficha    | 0 de 6     | 210 / 259 / 259    | 83    | 24           | 99            | Aberta |
| Fechar         | 0 de 12    | 175 / 201 / 201    | 87    | 19           | 62            | Aberta |

#### Comparações no aparelho

A ordem foi **ABBACCA ABBACCA**. Em cada bloco a quarta abertura é controle dos dois ensaios. Comparei B com os extremos de ABBA e C com os de ACCA. São quatro aberturas por coluna, oito fechamentos. B aplicou `content-visibility: auto` aos itens da grade e estimou em 245 px a altura ainda desconhecida, para poupar layout fora da tela. Isso não reduz o número de componentes que o React hidrata. C elevou a prioridade das imagens como no ensaio emulado. Conferi o estilo e a prioridade no navegador. Medianas em ms.

| Comando                           | A de ABBA | B     | A de ACCA | C     |
| --------------------------------- | --------- | ----- | --------- | ----- |
| Foco                              | 361       | 361   | 366       | 370   |
| Limpar                            | 140       | 156   | 143       | 134   |
| Primeira ficha                    | 241       | 252   | 257       | 238   |
| Outra ficha                       | 210       | 201   | 210       | 201   |
| Fechar                            | 170       | 173   | 177       | 167   |
| Enter aos títulos                 | 464       | 364   | 462       | 953   |
| Enter aos pôsteres                | 1.457     | 1.191 | 1.457     | 1.683 |
| Toque ao artigo da primeira ficha | 491       | 496   | 493       | 488   |

**Descartei as duas alternativas.** B antecipou os pôsteres nos quatro pares (3.081 → 1.010, 1.457 → 1.191, 1.340 → 1.313 e 1.558 → 1.245 ms), mas limpar e abrir a primeira ficha pioraram em três dos quatro pares cada. C atrasou os pôsteres nos quatro pares. Mesmo com o intervalo das imagens menor, os títulos chegaram mais tarde. Nenhum toque em B ou C atingiu 100 ms. A recuperação dos pôsteres continua parcial na emulação e aberta no aparelho. Não medi trabalho por quadro nesta rodada.

### O primeiro toque durante a hidratação · #4913 · 28/12/2026

**O React executa trabalho síncrono de hidratação durante o `pointerdown`.** No perfil móvel emulado, a maior tarefa que cruzou o toque durou 165 ms na mediana de 14 aberturas sem trace. Em cada uma houve uma tarefa de pelo menos 117 ms entre apertar e soltar. Medi com `PerformanceObserver` em `longtask`. O roteiro espera o Chrome confirmar o início do toque antes de contar os 50 ms para soltar. Por isso o trabalho ao apertar pode alongar o próprio toque medido.

Gravei à parte quatro aberturas do mesmo build de `416a5fd6c`, com as sondas temporárias e as duas variantes desligadas. Usei o trace do Chrome e o perfil de CPU pelo CDP (intervalo pedido de 500 µs), só em torno do foco. Localizei as funções pelos mapas do build de e2e. Nas quatro, o despacho do `pointerdown` ocupou 276 de 287, 271 de 280, 361 de 373 e 464 de 481 ms da tarefa. O perfil encarece a execução. Uso esses tempos para localizar o trabalho, sem compará-los com a meta.

No React DOM 19.3.1, a pilha passou por `dispatchDiscreteEvent`, `dispatchEvent`, `flushSyncWork$1`, `flushSyncWorkAcrossRoots_impl`, `performSyncWorkOnRoot` e `performWorkOnRoot`. Dali vieram a renderização síncrona (`renderRootSync` e `workLoopSync`) e o commit. Depois de `flushSyncWork$1`, o React chama `markRetryLaneIfNotHydrated` e volta a verificar com `findInstanceBlockingEvent` se o evento continua bloqueado. A pilha não mostra se a hidratação terminou durante o toque. No código do site, a função com mais amostras contando as chamadas internas nas quatro aberturas foi `GalleryQuickFilters` (39, 41, 63 e 73 de 519, 516, 628 e 733 amostras da tarefa). Uma das pilhas passa por `listOf`, `listChoices` e `cycled`, que monta a próxima consulta de cada opção de menu. O custo se reparte entre muitos componentes.

**O que a gravação do Redmi permite concluir.** Revisei as seis aberturas A válidas do pedido 48. Do carimbo de `pointerup` ao início do ouvinte de captura de `click` foram 214, 250, 230, 202, 225 e 238 ms. A sonda observava a entrada no ouvinte de `pointerup`, mas só guardou os intervalos agregados. Não dá para separar a espera pela entrega de `pointerup` da espera posterior pelo clique, nem atribuir esses 225 ms à mesma pilha. Nas seis A emuladas o mesmo intervalo foi de 15 a 24 ms.

#### Foco ao soltar e carregamento dos pôsteres

No mesmo build, sem trace, rodei **ABBACCA ABBACCA** com a fixture, Chrome headless, um worker e contexto novo por abertura. Comparei os pares vizinhos de ABBA e de ACCA, com a quarta abertura de cada bloco servindo às duas comparações. Medianas pelo posto mais próximo, em ms. A ficha precisava ter o artigo no DOM antes de fechar.

- **B, foco no `pointerup` do toque primário**, sem cancelar o clique. O foco passou de 274 para 255 ms. Ganhou três dos quatro pares, mas o pior tempo passou de 334 para 458 ms. Da entrega de `pointerup` ao quadro com foco foram 24 e 23 ms. Limpar passou de 100 para 123 ms e piorou em três pares. Descartei.
- **C, carregar logo os seis pôsteres de “casa”**, mantendo a prioridade alta só no primeiro. Conferi o atributo `loading` das seis imagens. Do Enter aos pôsteres foram 886 e 964 ms, com piora nos quatro pares. Do toque ao artigo foram 611 e 659 ms. Descartei.

Em cada abertura houve três novos pedidos de imagem entre o Enter e o toque na ficha, sem troca de imagem. Em 11 das 14, dois arquivos JavaScript de 174.041 e 97.975 bytes transferidos ainda baixavam durante esses pedidos. Do início do primeiro pedido de imagem ao fim do último foram 559 a 658 ms com a sobreposição e 457 a 463 ms nas outras três. A associação reforça a hipótese de disputa de rede. A recuperação para 727 ms continua aberta.

#### Calcular o destino só ao ler a opção

Em `3d886f90c`, repeti o roteiro sem trace em **ABBA ABBA**. B calculava `next` de cada opção de lista e da fileira de serviços só quando alguém lia a propriedade. Rótulos e seleção continuavam imediatos. Até a medição do foco, o navegador chamou `cycled` 108 vezes em cada A e seis em cada B. São cálculos locais, sem pedido ao servidor.

| Par | Foco A → B (ms) | Maior tarefa durante o foco A → B (ms) | Enter aos pôsteres A → B (ms) | Primeira ficha A → B (ms) | Artigo A → B (ms) |
| --- | --------------- | -------------------------------------- | ----------------------------- | ------------------------- | ----------------- |
| 1   | 401 → 242       | 221 → 116                              | 983 → 968                     | 259 → 219                 | 676 → 592         |
| 2   | 234 → 323       | 124 → 205                              | 978 → 944                     | 242 → 274                 | 581 → 694         |
| 3   | 249 → 227       | 134 → 111                              | 975 → 962                     | 302 → 222                 | 729 → 571         |
| 4   | 349 → 216       | 183 → 112                              | 722 → 965                     | 223 → 353                 | 1.928 → 956       |

**Descartei B.** A mediana do foco caiu de 249 para 227 ms, com melhora em três pares e nenhuma resposta até 100 ms. A primeira ficha demorou mais nos pares 2 e 4. O artigo demorou mais só no par 2, de 581 para 694 ms. No quarto par, a antecipação do artigo veio junto com 243 ms a mais para os pôsteres. As oito aberturas tiveram seis imagens nos resultados de “casa”, sem troca. A amostra não demonstra ganho repetível sem regressão. Retirei as sondas e as variantes.

### Links da grade durante a hidratação · #4913 · 29/12/2026

**O primeiro toque na caixa respondeu mais cedo em 20 de 30 pares.** A mediana da diferença dentro de cada par foi de 43 ms a menos. Nenhum dos 60 toques ficou em 100 ms. A maior tarefa de pelo menos 50 ms que cruzou o intervalo do toque até a resposta diminuiu ou desapareceu em 23 pares. A hidratação síncrona continua sendo o principal atraso identificado nesse comando. O trabalho dos links explica parte dele.

Um toque comum no cartão já abre a ficha ou as estrelas. Mesmo assim, cada cartão pedia ao roteador que preparasse a navegação para a página inteira. Na grade inicial de 24 cartões contei 96 ou 97 construções de URL de filme ou série com a base interna de `AppLink` até medir o foco, e 192 ou 193 até os resultados do Enter. Com um link HTML para os cartões que abrem ficha, foram zero em todas as dez aberturas instrumentadas. São operações locais. O destino do link e os eventos de intenção continuam os mesmos. O cartão de cinema continua no roteador.

Usei a gravação de produção da fixture do pedido 48 descrita acima, com as mesmas limitações de respostas ausentes. Troquei só o tipo de link e retirei a propriedade do roteador no módulo servido com gzip. O código relevante da gravação corresponde ao da base `53cd07e92`. Não fiz um novo build. Chrome 159.0.8154.113 headless, perfil móvel emulado, contexto novo, CPU 4 vezes mais lenta, 150 ms e 1,6 Mbps desde a abertura. Cada série tem dez pares adjacentes. A é o controle e D, o link HTML. Cinco blocos ADDA por série, DAAD na segunda. A primeira usou as sondas do fluxo, a segunda contou URLs e a terceira mediu a CPU pelo CDP com `threadTicks`. Na terceira, A não mostrou o sexto resultado em 45 s uma vez. Guardei a tentativa à parte e repeti o par inteiro. A causa ficou aberta.

Medianas em ms pelo posto mais próximo, A → D. O artigo é a entrada no DOM da primeira ficha, exigida antes de fechar. Cada série tem 20 fechamentos por versão.

| Medida                    | Fluxo     | Contagem  | CPU       |
| ------------------------- | --------- | --------- | --------- |
| Foco                      | 236 → 158 | 385 → 380 | 227 → 236 |
| Limpar                    | 95 → 103  | 114 → 112 | 103 → 98  |
| Primeira ficha            | 203 → 200 | 393 → 328 | 222 → 259 |
| Outra ficha               | 147 → 151 | 242 → 227 | 158 → 169 |
| Fechar                    | 121 → 126 | 173 → 178 | 124 → 125 |
| Enter aos pôsteres        | 929 → 915 | 941 → 951 | 906 → 930 |
| Toque ao artigo           | 493 → 499 | 866 → 784 | 559 → 605 |
| Uso da CPU da máquina (%) | 9 → 9     | 16 → 19   | 12 → 10   |

A carga variou muito, até 69% na média de uma abertura. O pior foco por série passou de 613 para 755, de 625 para 759 e de 517 para 357 ms. A soma de tempo de CPU das tarefas da página até o segundo fechamento caiu em sete dos dez pares, mas a mediana por versão subiu de 1.221 para 1.437 ms. Não dá para concluir que o custo total caiu.

Nos 30 pares, as medianas das diferenças foram +1 ms ao limpar, −4 e +2 ms ao abrir, 0 e +4 ms ao fechar, −12 ms até os pôsteres e +6 ms até o artigo. O artigo atrasou em 16 pares. Como conferência posterior, nos 19 pares em que as duas aberturas usaram até 20% da CPU e diferiram em no máximo cinco pontos percentuais, o foco melhorou em 15, com mediana de 60 ms a menos. Nesse recorte o artigo veio 16 ms antes e os pôsteres 12 ms antes na mediana. Nenhuma troca de imagem. Os tempos da ficha e dos pôsteres continuam inconclusivos. **Foco parcial, demais metas sem mudança.** Faltam a confirmação no aparelho e a cadência dos quadros.

Descartei outra alternativa em ABBA. Isolar só a fileira de chips em `Suspense` fez o primeiro botão receber as propriedades do React cerca de 191 ms depois do marco de disponibilidade da navegação nas duas aberturas, contra 94 e 68 ms. A sonda verifica a cada quadro.

#### Conferência com os componentes compilados · #5447

O CI de PR para `spec/*` pula o build e o job de build não arquiva a saída do site. Não havia dois artefatos de lançamento para comparar. Compilei a Galeria e a ficha em produção com Vite e o React Compiler, lendo `gallery.tsx` e `title-ahead.ts` diretamente de `53cd07e92` (A) e `ef87f1150` (D). São os únicos módulos de produção que diferem. Não editei os pacotes gerados.

A fixture isolada usa o roteador em memória e a Galeria com 24 cartões. Gerei o HTML de cada versão com `renderToString` em outra página. O DOM inicial foi igual ao ordenar os atributos. Cada abertura hidrata esse HTML num contexto novo do Chrome headless com o perfil móvel e a redução de CPU de 4 vezes. A busca, a ficha e os JPEGs sintéticos têm respostas locais com 150 ms de espera. A ficha recebe os dados da história de filme, sem visão personalizada e sem parecidos. Os tempos vêm do primeiro quadro em que a sonda vê o foco, os seis resultados, as seis imagens corretas carregadas, o nome ou o artigo com o nome. Os toques incluem a espera de 50 ms. A composição dos arquivos e o servidor são os da fixture. Não se pode comparar esses tempos diretamente à meta histórica dos pôsteres.

**Busca direta.** Cinco blocos ADDA e cinco DAAD. Inserção do texto de uma vez, Enter e toque 550 ms depois das imagens. Rede local sem limite de banda. CPU mediana de 9% nas duas versões e máxima de 12% em A e 15% em D, por abertura. Nas 40 aberturas houve uma resposta de título por abertura, sem erros HTTP, pedidos que falharam, erros do navegador ou recuperação da hidratação. Tempos em ms por posto mais próximo. A última coluna conta os pares em que D foi mais rápida.

| Medida             | A p50 / p95 / máximo | D p50 / p95 / máximo | Pares |
| ------------------ | -------------------- | -------------------- | ----- |
| Foco               | 204 / 244 / 259      | 188 / 361 / 463      | 13/20 |
| Enter aos títulos  | 202 / 214 / 223      | 205 / 227 / 297      | 8/20  |
| Enter aos pôsteres | 369 / 378 / 386      | 372 / 398 / 473      | 9/20  |
| Toque ao nome      | 180 / 341 / 422      | 174 / 203 / 206      | 11/20 |
| Toque ao artigo    | 521 / 721 / 948      | 481 / 581 / 599      | 15/20 |

A mediana da diferença pareada foi de −16 ms no foco e −32 ms no artigo. O foco e os pôsteres pioraram no p95 e no máximo. A mediana dos pôsteres mudou só +1 ms dentro dos pares.

**Busca com correção.** Mesmos blocos, agora com 1,6 Mbps depois do foco. Digitei uma busca sem resultado, corrigi duas letras, esperei 450 ms depois da imagem do único resultado, limpei e digitei a busca de seis títulos com Enter. Toquei no primeiro cartão 120 ms depois dos pôsteres. Nas 40 aberturas, arquivos JavaScript pedidos antes de limpar ainda baixavam depois de Enter. Nenhum erro HTTP, pedido com falha, erro do navegador ou recuperação da hidratação. Uma abertura A recebeu duas respostas de título em vez de uma. Não identifiquei o motivo. Mantive todas as amostras.

| Medida             | A p50 / p95 / máximo  | D p50 / p95 / máximo  | Pares |
| ------------------ | --------------------- | --------------------- | ----- |
| Foco               | 219 / 266 / 267       | 194 / 260 / 310       | 15/20 |
| Enter aos títulos  | 406 / 475 / 761       | 403 / 455 / 481       | 11/20 |
| Enter aos pôsteres | 1.168 / 1.220 / 1.419 | 1.174 / 1.238 / 1.518 | 10/20 |
| Toque ao nome      | 174 / 252 / 320       | 176 / 287 / 473       | 6/20  |
| Toque ao artigo    | 521 / 777 / 847       | 535 / 843 / 856       | 9/20  |

Cada abertura começou com a CPU em até 15%. Durante a abertura, a mediana foi de 10% em A e 11% em D, com máximos de 16% e 33%. Nos 20 pares, a mediana da diferença foi de −22 ms no foco, −8 ms nos pôsteres e 0 ms no artigo. Nos 18 pares com CPU em até 15% nas duas aberturas e diferença de até cinco pontos percentuais, foram −22, −15 e 0 ms.

**Foco parcial.** Só um toque em D com correção respondeu em até 100 ms. O ganho de mediana se repetiu, mas o pior foco aumentou nos dois roteiros. O ganho do artigo na busca direta não se repetiu com correção, e o p95 dos pôsteres aumentou nos dois roteiros. A comparação dos pacotes de lançamento e a recuperação dos pôsteres continuam abertas.

#### Repetição no Linux e retirada da mudança · #5447 · 30/12/2026

**Resultado inconclusivo pela regra fixada antes de medir. Retirei o link HTML da grade.** O foco não melhorou e nenhum limite de piora foi passado.

Comparei duas builds completas (`pnpm build`), iguais fora de `gallery.tsx` e `title-ahead.ts`. A é `5f2df19f0` e D acrescenta os links HTML. Rodei no e2e, com a fixture do motor, numa máquina Linux com Ryzen 7 250 (16 threads) e governador `performance`, no Chrome 159.0.8154.112 headless, com o perfil móvel e a CPU 4 vezes mais lenta. A rede lenta começa depois do foco. Foram 140 pares em dez blocos, um por vez, com a ordem alternada. Cada abertura esperou a CPU da máquina em até 25%. Oito pares foram repetidos inteiros, sem olhar os tempos: sete por passarem de 50% de CPU e um porque a máquina não acalmou em cinco minutos. As 280 aberturas que contam terminaram sem falha. Durante elas, a mediana de CPU foi de 25% em A e 26% em D.

Tempos em ms por posto mais próximo. Os intervalos são de 95%, por reamostragem dos pares, e as diferenças são D − A.

| Medida             | Pares | A p50 / p95 / máximo | D p50 / p95 / máximo | Diferença mediana | Diferença do p95 |
| ------------------ | ----- | -------------------- | -------------------- | ----------------- | ---------------- |
| Foco               | 140   | 107 / 117 / 136      | 106 / 117 / 138      | −0,1 (−1 a +1)    | 0 (−1 a +1)      |
| Pôsteres, correção | 60    | 865 / 920 / 927      | 860 / 917 / 921      | −0,3 (−10 a +12)  | −3 (−17 a +9)    |
| Pôsteres, direta   | 40    | 430 / 470 / 482      | 431 / 462 / 470      | −0,1 (−10 a +7)   | −8 (−24 a +9)    |

A regra pedia um ganho no foco com 95% de confiança, e o intervalo contém o zero. Os limites de piora do foco e dos pôsteres foram cumpridos. Fora da regra, o nome da ficha veio 10 ms depois na busca com correção (+2 a +18) e não mudou na direta.

**O que esta medida não prova.** A sonda espera a página repousar antes do toque, e nenhuma das 280 aberturas teve uma tarefa longa cruzando o foco. A mudança reduz trabalho da hidratação, então o toque durante a hidratação continua sem confirmação em builds completas. A alta de 93 ms no p95 do foco, vista no Windows, não se repetiu, mas a causa dela não foi achada: aqui a condição que atrasava o toque não apareceu. Uma nova tentativa precisa tocar enquanto a página hidrata, com regra e amostra próprias.
