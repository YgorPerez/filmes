# Finder na TV: quantos cartões a fileira longa mantém montados ([#4408](https://github.com/YgorPerez/filmes/issues/4408))

**Nenhuma janela menor serve. O Início continua como está**, com a fileira inteira montada até 24 títulos. Com 8 ou 12 cartões, a seta segurada passa por buracos na fileira. Com 12, setas rápidas também se perdem: metade das rajadas de três parou no título errado. Nada do Finder mudou.

A janela de 12 deixou as setas simples mais rápidas em quase toda abertura. Montar menos cartões ajuda, mas não desse jeito.

## As versões comparadas

Três APKs de teste, iguais em tudo menos no número de cartões que a fileira em foco mantém montados. A comparação dos arquivos só achou diferença no pacote JavaScript e no manifesto dele.

A fileira é a sétima do Início, Estreias de séries, a mais longa: 24 títulos e o "Ver todos". A contagem vem da árvore de telas do aparelho:

| Versão | Parada no começo |     No título 11 |    De volta ao 8 | No último título |
| ------ | ---------------: | ---------------: | ---------------: | ---------------: |
| 8      |                8 |                8 |                8 |  8 e "Ver todos" |
| 12     |               12 |               12 |               12 | 12 e "Ver todos" |
| Hoje   | 24 e "Ver todos" | 24 e "Ver todos" | 24 e "Ver todos" | 24 e "Ver todos" |

O ticket pedia também uma versão de 24. Ela seria igual à de hoje: uma fileira de até 24 títulos já fica inteira enquanto o controle descansa (`WHOLE`, em `packages/finder/shelf-window.ts`). A maioria das outras fileiras tem 12 títulos ou menos, e nelas uma janela de 12 não mudaria nada.

A janela testada tem sempre o mesmo tamanho, com 1 cartão antes do foco na de 8 e 2 na de 12. Ela anda quando sobra menos de um cartão de folga e se recentra quando o controle descansa. Outra regra de andar poderia dar outro resultado.

## O que cada uma faz

A rota `shelf-edges` segura a seta até o fim e de volta, inverte no meio, para e solta, abre o menu, volta dele, dá OK e volta da página.

| Verificação no Fire Stick            | 8 (2 aberturas)                     | 12 (1 abertura)                     | Hoje (1 abertura)                     |
| ------------------------------------ | ----------------------------------- | ----------------------------------- | ------------------------------------- |
| Segurar para a direita               | faltam cartões e outros ficam cinza | faltam cartões e outros ficam cinza | fileira cheia, um cartão cinza no fim |
| Segurar para a esquerda até o começo | chega, com cartões cinza            | chega                               | chega                                 |
| Inverter no meio, soltar             | para num título aberto              | para num título aberto              | para num título aberto                |
| Parar no "Ver todos" e ficar nele    | sim                                 | sim                                 | sim                                   |
| Menu, voltar dele, OK, Voltar        | certo                               | certo                               | certo                                 |

Os buracos da versão de 8 apareceram nas duas aberturas, a segunda com as imagens já no cache. Por isso ela ficou fora da medição de tempo.

Nas histórias, as três versões passaram nas 56 do Início na TV. A `TVLongShelf`, nova, anda por uma fileira de 24 até as duas pontas, inverte, corre, vai ao menu e dá OK. O navegador monta os cartões rápido demais para mostrar os buracos, e só o aparelho os mostra.

## O tempo

Oito aberturas de cada, alternadas. Eram seis; uma da versão de 12 saiu muito pior que as outras e gravei mais dois pares para ver se isso se repetia. Todas entram na conta. Tempos em ms, da tecla até o foco apresentado:

| Medida                                               |   n | 12: p50 / p95 / máx. | Hoje: p50 / p95 / máx. |
| ---------------------------------------------------- | --: | -------------------: | ---------------------: |
| Primeira seta da abertura                            |   8 |      743 / 849 / 849 |        632 / 999 / 999 |
| Setas simples, com a primeira                        | 176 |    179 / 769 / 1.290 |        184 / 580 / 999 |
| Seta simples até a imagem pronta                     | 176 |  387 / 1.260 / 1.957 |    395 / 1.050 / 1.816 |
| Para baixo e para cima                               |  40 |    236 / 984 / 1.011 |      303 / 757 / 1.169 |
| Seta segurada: última repetição até parar com imagem |  16 |  474 / 1.316 / 1.316 |    731 / 1.327 / 1.327 |

Com 8 ou 16 amostras, o p95 é o pior caso. Nenhuma seta ficou em 100 ms em nenhuma das duas.

| Sucesso                                     |         12 |       Hoje |
| ------------------------------------------- | ---------: | ---------: |
| Setas simples respondidas                   | 176 de 176 | 176 de 176 |
| Setas rápidas (150 ms) sem resposta própria |   35 de 96 |    5 de 96 |
| Rajadas que pararam no título certo         |   16 de 32 |   32 de 32 |
| Seta segurada parada em até 350 ms          |    5 de 16 |    0 de 16 |

Conferi nos quadros duas rajadas da versão de 12: em cada uma, três setas andaram dois títulos. A causa não foi investigada.

**Estabilidade entre aberturas.** Mediana das setas simples de cada abertura, na ordem:

- 12: 164, 169, 180, 165, 171, **444**, 185, 182. O p95 vai de 253 a 1.107.
- Hoje: 177, 183, 188, 180, 219, 188, 175, 179. O p95 vai de 371 a 580.

A abertura ruim não se repetiu, e a causa é desconhecida. Sem ela, a versão de 12 teria mediana de 173 e p95 de 699.

**Memória** (PSS total depois da rota, mediana e extremos): 327 MB na de 12 (303 a 339) e 322 MB na de hoje (314 a 347). Montar metade dos cartões não economizou memória que apareça aqui.

**Custo de quadro**, num traço de cada: média de 7,0 ms na de 12 e 7,2 ms na de hoje; 1% mais lento de 85,1 e 84,6 ms. É um traço só por versão, e a diferença não quer dizer nada.

## Condições

Fire Stick AFTSS (Fire OS 7, Android 9), app de teste sem o Motor, 28/12/2026, das 06h30 às 07h25. Cada execução reinstalou o APK, começou com o app fechado e a compilação da instalação (`speed-profile`), e conferiu que não havia espelho de tela antes e depois. O método e os limites dele são os do [#4407](2026-12-27-tv-keydown-baseline.md).

Para repetir numa fileira qualquer: `node packages/finder/tv-latency-run.ts record <pasta> --shelf=6 --far=10`, `trace <pasta> --shelf=6` e `screen-record shelf-edges <pasta>`. As gravações mostram uma Casa real e ficam fora do repositório.
