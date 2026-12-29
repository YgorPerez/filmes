# As primeiras setas do Início da TV ([#4406](https://github.com/YgorPerez/filmes/issues/4406))

**O anel chegou ao título certo em até 100 ms em 35 de 36 toques (97,2%) ao conferir o foco antes de iniciar o trailer, contra 32 de 36 (88,9%) no controle.** A segunda seta deixou de travar nas duas aberturas medidas. Ainda houve uma pausa de 1.274 ms em outra seta. A imagem após segurar Esquerda continua acima de 350 ms.

## Limite de fileiras

**Preparar só as duas fileiras de cada lado do foco não melhorou a resposta.** No teste alternado, o anel chegou ao título certo em até 100 ms em 31 de 36 toques com o app de hoje e em 30 de 36 com o limite. A meta é 95%. O limite saiu.

## A comparação

Fire Stick AFTSS a 59,94 Hz e 1080p, sem espelho, animações normais. O responsável pelo aparelho usou só o perfil de teste autorizado. As duas primeiras fileiras tinham 12 títulos cada. Entre elas havia um convite com um botão. A rota de [#4407](2026-12-27-tv-keydown-baseline.md) usou `--shelf=2` para passar pelo botão sem dispensá-lo. Antes de cada abertura, o responsável conferiu o perfil e o roteiro comparou os recortes do seletor e do Início com as referências locais.

A é a integração com o movimento nativo de [#5080](https://github.com/YgorPerez/filmes/pull/5080). B limita a preparação durante o descanso do controle às fileiras a até duas posições da atual, sem mudar os cartões da própria fileira. Os APKs de teste em modo release, sem o Motor, diferiam apenas no JavaScript e no manifesto dele.

Cada abertura tem 18 toques horizontais simples, a primeira seta incluída. Entram no denominador os que não responderam. O responsável conferiu no vídeo local os dois retornos ao primeiro título que o roteiro não reconhece pelo pôster e os casos lentos. O instante da resposta é o da apresentação do anel no lugar fixo sobre o título certo. A abertura do cartão e a imagem pronta contam à parte.

### Rodada alternada, pedido 32 do devq

Versão 1147. Cada linha é uma abertura, na ordem do teste. Tempos em ms.

| Versão | Primeira seta | Segunda seta | Em até 100 ms |
| ------ | ------------: | -----------: | ------------: |
| B      |          74,8 |      1.289,1 |         14/18 |
| A      |          76,7 |      1.537,9 |         16/18 |
| A      |          66,8 |      1.395,3 |         15/18 |
| B      |          58,0 |      1.103,4 |         16/18 |

| Medida, 36 toques por versão | A, p50 / p95 / máximo | B, p50 / p95 / máximo |
| ---------------------------- | --------------------: | --------------------: |
| Anel no título               |    54 / 1.395 / 1.538 |    51 / 1.103 / 1.289 |
| Cartão aberto                |   168 / 1.629 / 2.038 |   165 / 1.320 / 1.506 |
| Imagem pronta                |   421 / 1.896 / 2.155 |   429 / 1.537 / 1.740 |

Nos quatro casos, a segunda seta veio entre 1.841 e 1.874 ms depois da primeira. A primeira apresentação de qualquer quadro após a segunda seta demorou de 903 a 1.254 ms. A imagem anterior ficou parada, sem trailer visível. Um toque de A só tinha o tempo de composição de 45 ms. O responsável confirmou uma apresentação correta aos 74 ms, também dentro da meta.

Nas duas versões, segurar Baixo chegou ao fim. Segurar Cima de volta cortou a maior parte do cartão de cima e do anel nas duas tentativas, mesmo depois de 2 s. Inverter a direção chegou à fileira intermediária. Não ficaram fileiras vazias. Em B apareceu por instantes uma fileira só com espaços reservados.

### Rodada inicial, pedidos 10 e 18

Versão 1146, duas aberturas de A seguidas de duas de B em pedidos separados. A acertou 29/36, B 32/36. A primeira seta demorou 281 e 211 ms em A, 574 e 687 ms em B. A vantagem de B nos demais toques não se repetiu na rodada alternada. Nas duas versões, as oito rajadas terminaram no título certo. Em B, OK 60 ms depois de Direita abriu o segundo título e Voltar manteve o foco nele. Sem animação, Direita, Direita e Esquerda levaram ao segundo, terceiro e segundo títulos.

Em A e B, respectivamente, a mediana da primeira apresentação de qualquer quadro com gravação foi 50 e 47 ms, sem gravação 51 e 43 ms. Faltaram no vídeo 424 de 1.634 e 420 de 1.604 apresentações. A variação máxima do relógio foi 0,6 ms. O PSS depois das aberturas gravadas ficou em 298.475 a 301.633 kB em A e 260.298 a 294.347 kB em B.

Um trace por versão. O custo médio de CPU da interface e da renderização foi 5,8 ms em A e 5,6 ms em B. A média dos 16 quadros mais caros de 1.515 e 1.507 foi 55,9 e 60,8 ms, acima da meta de 16,67 ms. Nas oito setas espaçadas, o JavaScript ocupou a CPU por 14,6 e 15,7 ms na mediana. Os maiores intervalos entre quadros dessas setas tiveram mediana de 22,9 e 21,2 ms. A imagem depois da última repetição de Esquerda demorou 673 e 442 ms em A, 720 e 528 ms em B. Nenhuma das quatro atingiu 350 ms.

## A pausa da segunda seta

Nos pedidos 43 e 55, o responsável detectou duas conexões ADB simultâneas. Nenhuma abertura dessas rodadas valeu para comparação. Depois da recuperação do aparelho no pedido 67 e da confirmação de exclusividade no 72, o responsável repetiu o diagnóstico no 75.

O trailer automático pode começar depois de 1.500 ms no cartão. O registro nativo mostrou que a seta já tinha chegado ao app quando ele começou a criar um WebView para o cartão anterior. Em uma abertura de controle, a seta chegou em 6 ms, a criação começou em 33 ms e levou 873 ms. A página começou a carregar em 1.037 ms e o anel apareceu no título certo em 1.210 ms. Todos os instantes contam a partir da tecla pressionada. O registro inicial se perdeu. A repetição com coleta contínua parou depois de três aberturas porque o seletor deixou de coincidir com a referência.

Preparar o provedor do WebView em segundo plano na abertura da Activity levou o resultado de 25/36 para 34/36 na rodada completa, mas aumentou o tempo de abertura em 607 ms na média. Mesmo com o provedor preparado, uma criação levou 269 ms e o anel demorou 548 ms. Tanto o preparo quanto a instrumentação ficaram fora da mudança.

## Conferir o foco antes de criar o WebView

Quando o trailer automático chega ao cartão, a versão candidata espera mais um intervalo de descanso do controle (250 ms) e confere o foco nativo. Se a pessoa saiu, a página não abre. Se ficou, o trailer pode começar 250 ms mais tarde. O descanso de 250 ms para abrir o cartão continua igual.

Na primeira tentativa, o anel chegou em até 100 ms em 35/36 toques nas duas ordens, contra 29/36 no controle em ABBA (pedido 109) e 26/36 em BAAB (122). Mas no pedido 122 os dois primeiros cartões da segunda fileira mostraram vídeo em movimento no controle e ficaram parados nas duas instalações da candidata. Havia WebView na tela. A versão seguinte permite ao Expo medir o filho que chegou depois do layout inicial. Os números da tentativa anterior ficam separados.

### Versão com o ajuste de layout, pedido 134

Fire Stick AFTSS nas mesmas condições do pedido 32, uma conexão, referências atualizadas, uma abertura de aquecimento por instalação. O controle A e a candidata B são da versão 1147. Os prefixos SHA-256 dos APKs são `fefbc9518a32` e `a869b8a40b4a`. A ordem foi BAAB, com as duas aberturas de A na mesma instalação. Tempos em ms.

| Abertura | Android TotalTime | Primeira seta | Segunda seta | Até 100 ms | PSS (KiB) |
| -------- | ----------------: | ------------: | -----------: | ---------: | --------: |
| B1       |             1.606 |          73,8 |         67,6 |      18/18 |   294.581 |
| A1       |             1.798 |          75,1 |      1.094,6 |      16/18 |   305.937 |
| A2       |             1.647 |          86,1 |      1.335,2 |      16/18 |   282.736 |
| B2       |             1.216 |          93,5 |         67,5 |      17/18 |   297.958 |

| Medida                           |     A, p50 / p95 / máximo |   B, p50 / p95 / máximo |
| -------------------------------- | ------------------------: | ----------------------: |
| Anel no título, 36/36 por versão |  70,9 / 1.094,6 / 1.335,2 |   65,3 / 93,5 / 1.274,3 |
| Imagem pronta, 35/36 por versão  | 435,0 / 1.528,4 / 1.852,3 | 350,9 / 587,0 / 1.608,0 |

A primeira seta entra na conta. Não faltou resposta do anel. O responsável conferiu os quadros adjacentes, inclusive os retornos 2 e 20. Em B2, só apareceu um quadro depois de 1.140,8 ms na tentativa 14. Essa abertura sozinha ficou abaixo da meta. A causa dessa pausa segue em aberto. O texto veio antes da imagem nos 72 toques. Uma imagem por versão ficou sem instante de apresentação. Faltou correspondência para 44 de 1.487 apresentações em A e 44 de 1.482 em B. A variação máxima do relógio foi 0,633 ms. As duas aberturas por versão não bastam para concluir que o app inicia mais rápido.

A imagem estabilizou nos seguintes tempos desde a última repetição e desde a soltura, respectivamente.

| Abertura | Direita (ms) |                 Esquerda (ms) |
| -------- | -----------: | ----------------------------: |
| B1       |    218 / 214 |                     474 / 471 |
| A1       |    310 / 304 |                     504 / 502 |
| A2       |    453 / 444 | sem apresentação identificada |
| B2       |    250 / 244 |                     549 / 546 |

As oito rajadas por versão acabaram no destino certo. Faltou uma resposta intermediária em A2. O roteiro não classificou OK após segurar em nenhuma abertura. Na conferência manual em B, Direita e OK imediato abriram o terceiro título, Voltar recuperou o foco nele, Direita e Esquerda voltaram a ele e segurar Direita parou no quinto. Sem animação, Direita avançou um e Esquerda voltou. O responsável restaurou as escalas.

Nos dois cartões da segunda fileira em A e B houve vídeo em movimento, com WebView de 854 × 480, durante a observação de 30 s por cartão. Ao sair do cartão o WebView sumiu. Não houve erro visível. O áudio ficou bloqueado. O trace de B não trouxe marcadores de montagem do React Native e faltou tempo para outro de A. Não há comparação final de CPU. Esta rodada não reconferiu o corte vertical observado no pedido 32.
