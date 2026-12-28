# Finder na TV: para onde vai o JavaScript de uma seta no Início ([#4410](https://github.com/YgorPerez/filmes/issues/4410))

**Um quinto do JavaScript de cada seta redesenhava o pôster do cartão que fecha.** Agora o pôster fica montado embaixo do cartão aberto, sem aparecer. A mediana das setas simples caiu de 206 para 178 ms, e a das rápidas, de 183 para 160 ms. As duas melhoraram em 9 de 10 rodadas.

**A meta de 100 ms continua longe:** nenhuma seta chegou a ela, com ou sem a mudança. A primeira seta da abertura e o p95 das setas simples também não melhoraram.

## Para onde vai o tempo

O profiler do Hermes rodou num APK de teste durante três aberturas da rota da TV. Ele tira uma amostra a cada 10 ms, então os valores são médias de muitas setas. Entre a tecla e o commit que mostra o cartão novo passam cerca de 90 ms de JavaScript (34 setas; em outras 17 o recorte não achou o commit, e elas ficaram fora):

| Etapa                                  |   ms |
| -------------------------------------- | ---: |
| Antes do render (evento de foco)       | 10,5 |
| Render dos componentes                 | 25,0 |
| Criar e clonar os nós nativos          | 12,7 |
| O resto de completar a árvore, em JS   |  9,5 |
| React procurando contextos que mudaram |  5,0 |
| O resto do React no render             |  6,7 |
| Commit                                 | 20,3 |

A função mais cara do app era a das estrelas (6,4 ms por seta), quase toda em `toLocaleString`, que escreve a nota. Ela roda para o pôster do cartão que fecha, que era desmontado ao abrir e montado de novo ao fechar.

Depois desse commit ainda rodam cerca de 40 ms de outros renders, fora do caminho da resposta.

## A mudança

O `ShelfCard` mantém o `TitleCard` montado e põe o `WideCard` por cima. Aberto, o pôster fica com opacidade zero e fora do fluxo. Ao fechar, só o cartão largo sai. O `WideCard` deixou de montar uma segunda cópia do pôster, que servia para guardar a imagem na memória.

Na TV, a view em volta do pôster nunca é achatada (`collapsable={false}`). Se fosse, o Android criaria as views de novo a cada troca.

## Resultado

Dois APKs do mesmo código, com e sem a mudança. Dez aberturas de cada, em ordem alternada, cada uma com o APK instalado de novo. Tempos em ms, da tecla até o foco apresentado: p50 / p95 / máximo.

| Medida                           |   n |                   Sem |                   Com | Rodadas em que "com" foi melhor |
| -------------------------------- | --: | --------------------: | --------------------: | ------------------------------: |
| Setas simples, sem a primeira    | 170 |     206 / 418 / 1.703 |     178 / 426 / 1.040 |                         9 de 10 |
| Setas simples, com a primeira    | 180 |     209 / 481 / 1.703 |     181 / 646 / 1.040 |                               — |
| Primeira seta da abertura        |  10 |   581 / 1.253 / 1.253 |       652 / 915 / 915 |                         4 de 10 |
| Setas rápidas (150 ms)           | 120 |         185 / 287 / — |         161 / 255 / — |                         9 de 10 |
| Para baixo e para cima           |  50 |       214 / 452 / 913 |       179 / 308 / 411 |                         8 de 10 |
| Seta simples até a imagem pronta | 180 |     445 / 831 / 2.120 |     432 / 986 / 1.441 |                               — |
| OK no perfil até o Início pronto |  10 | 2.744 / 3.877 / 3.877 | 2.778 / 2.891 / 2.891 |                               — |

| Outras medidas                                 |      Sem |      Com |
| ---------------------------------------------- | -------: | -------: |
| Setas em até 100 ms                            |        0 |        0 |
| Setas rápidas sem resposta própria             | 5 de 120 | 5 de 120 |
| Rajadas que pararam no título certo            | 40 de 40 | 40 de 40 |
| Seta segurada parada em até 350 ms, à direita  |  8 de 10 | 10 de 10 |
| Seta segurada parada em até 350 ms, à esquerda |  0 de 10 |  0 de 10 |
| Memória (PSS), mediana                         |   303 MB |   305 MB |

Dois traces de cada build, um valor por trace:

| Medida                                   |            Sem |            Com |  Meta |
| ---------------------------------------- | -------------: | -------------: | ----: |
| JS na CPU, setas lentas                  | 84,6 e 89,2 ms | 67,7 e 75,0 ms |     — |
| JS na CPU, setas seguidas                | 71,6 e 73,8 ms | 61,5 e 50,8 ms |     — |
| Maior intervalo sem quadro, setas lentas |   119 e 132 ms |     86 e 86 ms |     — |
| Custo de quadro, média                   |   6,6 e 6,2 ms |   6,2 e 6,3 ms |  6,06 |
| Custo de quadro, 1% mais lento           | 77,3 e 73,6 ms | 63,3 e 63,8 ms | 16,67 |

**Quanto confiar.** Trocando ao acaso os lados dentro de cada rodada, a diferença das setas rápidas aparece em 0,4% das trocas. A das simples aparece em 56%, por causa de uma rodada só: na terceira, a abertura "com" ficou lenta inteira (469 contra 194 ms). Nas outras nove, "com" ganhou por 20 a 208 ms, e o trace confirma a causa. A primeira seta piorou 70 ms na mediana, mas em dez aberturas as faixas se cruzam e isso não prova uma piora nem a descarta.

## Comportamento

- **Pontas da fileira, inversões, menu, OK e Voltar:** duas aberturas de cada build na rota `shelf-edges`. As respostas deram os mesmos vereditos, e as telas ao fim de cada tecla, comparadas numa abertura de cada, foram as mesmas.
- **Animações desligadas:** uma abertura de cada. Setas simples: 163 sem, 151 com. As quatro rajadas pararam no título certo nos dois. As configurações do aparelho voltaram ao que eram.
- **Celular e web:** no celular o cartão nunca abre, e a view em volta do pôster não tem estilo, então o Android a achata. As histórias de TV e celular do Início e do menu passam. Nenhum celular físico foi usado. O site não usa esse cartão.
- **Entrega:** sem dependência nova e sem mudança no Android. Vai por uma atualização de JavaScript.

## O que falta para os 100 ms

Tirando o pôster, uma seta ainda gasta cerca de 64 ms de JS nos traces e um quadro de montagem de 35 a 45 ms. Em todas as setas simples, o anel sai do lugar fixo na hora e só volta quando o cartão novo monta: é essa volta que a medida espera. A seta segurada mostra a primeira mudança em 34 a 53 ms, porque o `RowSlide.kt` move a fileira sem esperar o JS.

O próximo passo é uma decisão: mover a fileira no lado nativo também no toque simples, e abrir o cartão em seguida. Isso muda o que o Dono decidiu no #3957, em que cada toque rápido abre o cartão na hora.

## Condições

Fire Stick AFTSS (Fire OS 7, Android 9), app de teste sem o Motor, 28/12/2026, das 10h27 às 11h45, sem espelho de tela antes nem depois de cada execução. Todas as execuções passaram pela conferência do seletor e do perfil. O método e os limites são os do [#4407](2026-12-27-tv-keydown-baseline.md). O APK de referência voltou ao aparelho no fim.
