# As primeiras setas do Início da TV ([#4406](https://github.com/YgorPerez/filmes/issues/4406))

**Sem acrescentar 250 ms ao início do trailer, o anel chegou ao título certo em até 100 ms em 32 de 36 toques (88,9%) no pedido 140.** Os 35 de 36 do pedido 134 incluíam essa espera. No diagnóstico seguinte, sete dos nove toques lentos chegaram durante a criação do WebView.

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

## Sem a espera adicional, pedidos 140 e 143

No pedido 134, a candidata esperava mais 250 ms mesmo quando a resposta da busca já tinha chegado. A decisão de [#4004](https://github.com/YgorPerez/filmes/issues/4004) é começar assim que ela chega. No 140, a candidata B (`e7ffa2a8109e`) deixou a fila da interface processar as entradas pendentes e conferiu o foco antes de criar o WebView, sem outro temporizador. O controle A foi o mesmo do 134. As comparações a seguir incluem a primeira seta e usam o percentil 95 pelo posto mais próximo, o 35º de 36 tempos em ordem crescente.

Em BAAB, a candidata acertou 32/36 (88,9%) e o controle 29/36 (80,6%). Nenhum toque simples ficou sem resposta. As primeiras setas levaram 92,9 ms ou menos. A segunda demorou 1.287,5 e 69,2 ms em B, 1.099 e 1.235,2 ms em A. Em B2, o toque 6 demorou 1.209,3 ms. O toque 14, que demorou 1.274,3 ms em B2 no pedido 134, levou 56,2 e 60 ms nas duas aberturas da nova candidata.

| Medida em ms, p50 / p95 / máximo |                         A |                        B |
| -------------------------------- | ------------------------: | -----------------------: |
| Anel no título, 36/36            |   73,05 / 1.099 / 1.235,2 | 67,4 / 1.209,3 / 1.287,5 |
| Imagem pronta, 35/36             | 436,7 / 1.532,8 / 1.652,3 |    433 / 1.788 / 1.926,8 |

Nos traces separados, faltaram marcadores de montagem. O responsável identificou o processo em primeiro plano e conferiu as fatias de Choreographer e RenderThread. A soma da CPU dos dois ficou em 5,1 ms na média em A e B. Nos 16 quadros mais caros dos 1.566 de A e dos 1.560 de B, chegou a 48,8 e 51,3 ms. O JavaScript ocupou em média 1,1 ms durante o trabalho da interface em cada versão. O intervalo mediano entre apresentações observadas foi 16,7 ms nas quatro aberturas. Só um dos oito testes de segurar confirmou a imagem pronta em até 350 ms da última repetição. Faltou o instante de apresentação em um deles.

Houve vídeo em movimento nos dois cartões nos dois APKs. Na candidata, OK 12 ms depois de soltar Direita abriu o título final e Voltar voltou a ele. As duas bordas e o menu funcionaram. Após segurar Baixo e Cima, o cartão em foco ficou inteiro. No pedido 143, a folha ficou aberta por 24,73 e 25,06 s nos dois cartões, além dos 20 s de limite de carregamento. Um Voltar recuperou o mesmo cartão com vídeo em movimento por mais 30 s, sem outra tecla. A folha cobria a imagem e impediu medir o início exato.

## Onde a seta esperou, pedido 147

Um único APK de diagnóstico (`2f5c5817c27e`), na ordem ABBA, registrou o relógio monotônico na chegada da seta ao app, na mudança de foco, no desenho e em cada etapa da criação da página. A é a candidata do pedido 140 com esses registros. Em B, depois de desenhar o seletor com foco num perfil, na primeira folga da fila da interface, outra thread pediu o agente de usuário padrão do WebView para carregar o provedor. As duas preparações levaram 1.019 e 962 ms. Nenhuma abriu a página do trailer.

**Em sete dos nove toques lentos, a criação do WebView já havia começado quando a pessoa apertou a seta.** A tabela mostra os casos acima de meio segundo. O zero é a tecla pressionada. Um valor negativo indica que o trabalho começou antes dela. O desenho é o da aplicação. A apresentação do anel sobre o título certo foi conferida à parte no vídeo e na camada do app.

| Abertura e toque | Início do construtor | Fim do construtor | Fim da chamada de carga | Seta no app |  Foco | Desenho | Apresentação |
| ---------------- | -------------------: | ----------------: | ----------------------: | ----------: | ----: | ------: | -----------: |
| A1, 2            |                  -87 |               783 |                     891 |         979 | 1.011 |   1.057 |      1.115,9 |
| B1, 8            |                  -32 |               258 |                     415 |         425 |   430 |     477 |        557,8 |
| B2, 16           |                 -156 |               236 |                     421 |         443 |   448 |     484 |        596,5 |
| A2, 2            |                  -79 |               897 |                   1.022 |       1.102 | 1.167 |   1.250 |      1.304,2 |

Nas outras três sobreposições, A1 toque 6 e A2 toques 6 e 9, a apresentação demorou 136,3, 137,3 e 128,5 ms. Em B1, os toques 1 e 2 levaram 111,3 e 103,2 ms sem sobreposição. No segundo, a página chegou depois da tecla e a conferência de foco evitou a criação.

A acertou 31/36 e B 32/36. O p95 foi de 1.115,9 para 557,8 ms. A imagem teve mediana de 447,7 e 412,2 ms (35 e 36 correspondências). A abertura do Android levou em média 1.731 e 1.870,5 ms, duas amostras por versão. A preparação só começou depois da abertura. Os dois cartões tocaram nas duas versões. O preparo no seletor saiu do experimento porque ainda deixou a tecla esperando pelo construtor e pela carga, além de fazer trabalho para quem pode nem chegar a um trailer.
