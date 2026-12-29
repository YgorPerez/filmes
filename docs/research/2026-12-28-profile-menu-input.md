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

## Separar a busca do menu (#4841)

Descartamos as duas variantes. Na primeira, o menu apareceu de 8,7 a 22,9 ms antes com mouse e de 26,9 a 27,0 ms antes com Enter, pelas medianas de cada par. Mas até quem nunca abre o menu baixou mais **11.558 bytes de JavaScript comprimido** em Você. Na segunda, mantivemos o posicionamento sob demanda. Nenhuma das 12 primeiras aberturas respondeu em até 100 ms.

### O que já estava na página

Conferimos os mapas dos arquivos pedidos em Você na base `416a5fd6c`. O arquivo compartilhado `floating` já trazia os utilitários, o portal e o controle de foco (`FloatingPortal` e `FloatingFocusManager`). O menu já os reutiliza. Para alinhar o painel ao botão e evitar que saia da tela, o `PopoverPrimitive.Positioner` de `ui/shadcn/popover.tsx` chama `useAnchorPositioning` e `usePositioner`. Esses dois, `useFloating` e os módulos core, dom e react-dom de Floating UI estavam em `overlay-parts`, que só chegou ao alcançar o botão. Não encontramos uma segunda cópia já carregada que pudesse substituir essa parte. Um posicionador próprio exigiria manter o alinhamento, a reação à rolagem e as colisões com a borda.

- **B** separou os imports. O carregador de Combobox passou a importar `combobox-parts` diretamente e `overlay-parts` exportou só o popover. Com dois consumidores, o posicionamento entrou no grupo `floating` de `vite.config.ts` (`minShareCount: 2`). O arquivo compartilhado cresceu de 23.843 para 35.394 bytes comprimidos. A diferença total inclui os outros arquivos. Da pressão até terminar o último pedido de JS da abertura, as medianas caíram de 94,8 para 74,3 e de 87,0 para 79,5 ms com mouse, de 89,2 para 74,5 e de 90,2 para 73,4 ms com Enter. A reabertura com mouse passou de 77,5 para 83,7 e de 76,0 para 83,6 ms. A maior tarefa da primeira abertura com mouse variou nos dois sentidos (25,5 para 22,6 e 22,9 para 24,2 ms).
- **C** repetiu B com `minShareCount: 3` nesse grupo. O código comum só aos dois controles voltou a vir sob demanda, em arquivos separados. O último pedido terminou entre 84,3 e 94,1 ms após a pressão nas quatro medianas. A economia de bytes não trouxe ganho consistente com mouse. A página ficou utilizável mais tarde nas quatro comparações com as bases anteriores, com carga variável na máquina. Esse limite de compartilhamento também afeta outros controles e depende de quantas entradas o build encontrar.

| Build                  | JS antes, bytes (pedidos) | JS ao abrir, bytes (pedidos) | Soma em bytes |
| ---------------------- | ------------------------: | ---------------------------: | ------------: |
| A, base                |              494.300 (20) |                   42.442 (2) |       536.742 |
| B, busca separada      |              505.858 (20) |                   18.840 (2) |       524.698 |
| C, posição sob demanda |              494.165 (20) |                   32.083 (4) |       526.248 |

Somamos `PerformanceResourceTiming.encodedBodySize` dos arquivos JS de `/assets/`, sem cabeçalhos, com gzip nível 5 de `e2e/compressed-site.ts`. Antes inclui pedidos iniciados mais de 35 ms antes da pressão. Ao abrir inclui os iniciados de 35 ms antes até 50 ms depois, para contar o foco ou a entrada do ponteiro. Os tamanhos se repetiram em todos os contextos. Só `overlay-parts` na base tinha 124.021 bytes sem compressão e 41.388 comprimidos.

### Rodadas na ordem de execução

Medianas de três aberturas por entrada em ms, desde a pressão até o primeiro sinal de opacidade. As duas últimas colunas contam quantas responderam em até 100 ms.

| Rodada | Índice | Mouse | Enter | Mouse até 100 | Enter até 100 |
| ------ | -----: | ----: | ----: | ------------: | ------------: |
| A1     |   2413 | 124,4 | 124,6 |           0/3 |           0/3 |
| B1     |   2567 | 101,5 |  97,7 |           0/3 |           2/3 |
| A2     |   3161 | 115,5 | 125,8 |           0/3 |           0/3 |
| B2     |   2721 | 106,8 |  98,8 |           0/3 |           2/3 |
| C1     |   2928 | 115,7 | 124,2 |           0/3 |           0/3 |
| A3     |   1823 | 127,7 | 138,4 |           0/3 |           0/3 |
| C2     |   2344 | 125,5 | 126,8 |           0/3 |           0/3 |

Ensaio local temporário com a medição do #5238, Chrome desktop sem janela, fixture, pôsteres locais, um worker, latência de 40 ms, 10.240 kbps e pressão de 50 ms. Cada contexto novo abriu diretamente `/voce`, esperou a página ficar pronta, abriu, fechou, reabriu e fechou. Escape devolveu o foco ao botão. O trace de cada sequência usou as categorias de `command-launch` e uma marca final para alinhar os relógios. Contamos a maior RunTask da thread principal iniciada entre a pressão e 5 ms depois do primeiro sinal. Nenhuma variante antecipou dados ou mudou os 120 ms.

Comparamos B1 e B2 com A1 e A2. Para C1 e C2 usamos A2 e A3, com B2 entre A2 e C1. A amostra pequena, o índice variável e a leitura por quadro limitam a comparação. Não medimos a navegação completa, a busca, outros clientes nem a apresentação física. Continua aberto o #4841.
