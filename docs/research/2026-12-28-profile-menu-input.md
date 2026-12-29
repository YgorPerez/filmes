# Resposta do menu do rosto no site (#4841)

O fechamento respondeu em até 100 ms nas 16 tentativas da base. A primeira abertura perdeu a meta nas oito. A [decisão do Dono](https://github.com/YgorPerez/filmes/issues/4841#issuecomment-8168335567) mantém os 120 ms. O [relatório anterior](https://github.com/YgorPerez/filmes/pull/5231) contava até sumir.

## O que apareceu

Quatro pares alternados base e candidata. Em cada rodada, um contexto novo para mouse e outro para teclado. Em Você, abrir, fechar, reabrir e fechar de novo. A tabela mostra a base, em ms desde pointerdown ou keydown. Medianas pelo posto mais próximo. A coluna de 100 ms usa a primeira mudança visível de opacidade na direção pedida, com meta de 95%. Um sinal de foco ou hover anterior à pressão não conta. Não vimos retorno próprio de pressionar no botão antes da soltura do mouse. Enter abre e Escape cancela ao pressionar, mesmo com a tecla ainda abaixada. O foco voltou ao botão após Escape.

| Comando        | Até 100 ms | Soltou | Início da transição | Primeiro sinal | p95 do sinal | Fim visual |
| -------------- | ---------: | -----: | ------------------: | -------------: | -----------: | ---------: |
| Mouse, abrir   |        0/4 |   55,0 |                   — |          116,4 |        128,9 |      116,4 |
| Mouse, fechar  |        8/8 |   54,7 |                59,9 |           71,7 |         82,8 |      186,8 |
| Mouse, reabrir |        4/4 |   54,1 |                71,5 |           83,1 |         89,1 |      198,4 |
| Enter, abrir   |        0/4 |   56,0 |                   — |          122,7 |        333,3 |      122,7 |
| Escape, fechar |        8/8 |   56,4 |                 6,8 |           17,3 |         19,9 |      132,5 |
| Enter, reabrir |        4/4 |   65,9 |                14,7 |           28,4 |         33,9 |      143,2 |

O mouse levou mais 61,3, 16,7 e 28,7 ms da soltura até o sinal, respectivamente. A primeira abertura já surgiu opaca, sem evento de início nem quadros intermediários. A reabertura animou. Os intervalos abaixo começam no primeiro sinal e vão até a opacidade final, mesmo quando dois quadros seguidos mostram o mesmo valor. O 1% mais lento é a média dos maiores intervalos, arredondando a quantidade para cima.

| Movimento      | Intervalos | Média | 1% mais lento | Maior |
| -------------- | ---------: | ----: | ------------: | ----: |
| Mouse, fechar  |        152 |   6,1 |           9,7 |   9,8 |
| Mouse, reabrir |         76 |   6,1 |           6,5 |   6,5 |
| Escape, fechar |        152 |   6,1 |          10,6 |  10,9 |
| Enter, reabrir |         76 |   6,1 |           6,5 |   6,5 |

## Onde ficou o tempo

No trace da base, medianas em ms. Despacho é a duração de EventDispatch por evento. A coluna seguinte soma pointerup e click no mouse ou só click no teclado. Estilo e layout somam UpdateLayoutTree e Layout. A tarefa é a maior RunTask iniciada no intervalo. As colunas se sobrepõem e não devem ser somadas.

| Comando        | Despacho inicial | Soltura do mouse e clique | Estilo e layout | Maior tarefa |
| -------------- | ---------------: | ------------------------: | --------------: | -----------: |
| Mouse, abrir   |              0,6 |                       0,7 |             3,9 |         25,8 |
| Mouse, fechar  |              0,6 |                       3,7 |             3,8 |          5,6 |
| Mouse, reabrir |              0,4 |                      12,8 |             3,9 |         13,7 |
| Enter, abrir   |              0,7 |                       1,5 |             5,4 |         33,4 |
| Escape, fechar |              4,1 |                         0 |             3,8 |          4,2 |
| Enter, reabrir |              0,4 |                      10,9 |             3,5 |         11,5 |

A hipótese de layout dominante ficou fraca. Para isolar a espera do código sob demanda, a candidata importou apenas os módulos do painel e do popover antes da medição, sem abrir o menu nem ler perfis adicionais. É um limite favorável para a [antecipação de módulos](https://react.dev/reference/react-dom/preloadModule). O custo de buscar e avaliar esse código saiu da janela medida. Os dois arquivos ocupam juntos 135 kB sem compressão, fora dependências.

| Primeira abertura, ms | Base por rodada       | Candidata por rodada | Até 100 ms na candidata |
| --------------------- | --------------------- | -------------------- | ----------------------: |
| Mouse                 | 116 / 129 / 124 / 110 | 101 / 108 / 103 / 80 |                     1/4 |
| Enter                 | 114 / 134 / 123 / 333 | 44 / 45 / 43 / 36    |                     4/4 |

O ganho na primeira abertura se repetiu. Dois atrasos da candidata com mouse atravessaram o limiar entre amostras. O despacho da soltura e clique passou a 36,3 ms com mouse e o clique a 37,6 ms com Enter. A maior tarefa subiu para 37,6 e 39,0 ms. As medianas de reabertura passaram a 88,7 e 30,6 ms. Os fechamentos responderam em 71,2 e 19,1 ms, com 9,7 e 10,6 ms no pior 1% dos intervalos. Descartamos a antecipação geral pelo custo de carregamento, pela tarefa maior e pela falta de prova de que a primeira tela continua tão rápida. Continua no #4841 testar uma antecipação seletiva com o custo da navegação incluído.

## O timeout do teclado

A URL e a aba já diziam Você enquanto o título ainda era o do Início. Enter chegou ao botão correto e o foco passou ao rosto em uso. O menu apareceu em 28,5 ms e sumiu durante a troca de página. O teste seguiu após 10 s sem o menu estabilizar e só falhou 20 s depois ao procurar o rosto de volta. Agora a passagem no desktop exige o título do perfil esperado e aponta a etapa que não terminou. O celular tem outro título e não usa esse menu. Com a correção, as três passagens completas de mouse e as três de teclado terminaram sem divergência de perfil (índice 1749). Nessa verificação a porta do login falso já estava ocupada. O teste usou o serviço local que respondeu nela. A comparação de desempenho rodou separadamente sem esse aviso.

## Como conferir

Usamos o build base da rodada anterior, com o mesmo código do site de 41b0b19d9, Chrome headless desktop, fixture, pôsteres locais e um worker. Índice 2036. Para repetir o fluxo completo em frontend, siga o [protocolo de #4449](2026-12-28-web-flow-baselines.md#como-repetir) com o filtro `-g "on the profiles"`. Cada linha `menu motion` traz a soltura, transitionstart, primeiro sinal, fim e intervalos em ms. Para o isolamento acima, o ensaio temporário começou diretamente em /voce, aguardou a prontidão da página, alternou os imports dinâmicos dos dois módulos do build com a base e gravou o trace de cada sequência com as categorias de command-launch. Usou uma marca de performance no fim para alinhar o relógio da página ao da thread principal. Contou eventos iniciados da pressão até 5 ms depois do desfecho do comando original, que na reabertura já reconhecia os rostos durante a animação.

A leitura de opacidade após cada quadro recebe o horário do próximo quadro. É uma aproximação conservadora do primeiro sinal. Os intervalos medem a cadência observada pela página, sem medir a apresentação física nem o custo de CPU por quadro. O p95 aqui é o pior caso de poucas tentativas. A amostra não certifica a meta em produção.
