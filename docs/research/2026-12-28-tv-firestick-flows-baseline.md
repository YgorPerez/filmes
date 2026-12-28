# Finder na TV · Nove fluxos no Fire Stick ([#4418](https://github.com/YgorPerez/filmes/issues/4418))

> **Rascunho.** Faltam o player (#4444), a repetição da sessions-11, que ficou sem vídeo, e a análise. As tabelas ainda não têm texto e não devem ser citadas.

Aparelho: AFTSS, Fire OS 7.7.1.8, 1920 × 1080 a 59,94 Hz. App: `cloud.temestudo.finder.debug`, versionCode 1144 (`1.2.0-beta.61`), SHA-256 `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`, compilação `speed-profile`. Coleta em 28/12/2026, das 02h03 às 03h28.

Todas as execuções abaixo foram gravadas sem espelho de tela. As anteriores, com o espelho ligado, saíram das tabelas e servem só de comparação. Os dois conjuntos foram gravados um depois do outro, não alternados. A parte da CPU que o espelho usava durante uma execução é desconhecida.

O custo de quadro é um proxy: vai do começo do quadro na thread de UI ao fim na RenderThread e inclui esperas.

## #4424 · Abertura e primeiro comando

| Measure (ms)                                                | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| ----------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response              |       5 |        0 |  142.8 |  258.7 |  258.7 |     0.0% |
| cold, → first change                                        |      10 |        0 |  326.6 |  884.5 |  884.5 |     0.0% |
| cold, → response                                            |      10 |        0 | 5931.5 | 7284.6 | 7284.6 |     0.0% |
| cold, → settled                                             |      10 |        0 | 5931.5 | 7284.6 | 7284.6 |     0.0% |
| cold, key → first app presentation                          |      10 |        0 | 1635.7 | 2680.0 | 2680.0 |     0.0% |
| cold, longest gap with no frame before the response         |      10 |        0 | 1635.7 | 2680.0 | 2680.0 |     0.0% |
| first-picker, → first change                                |      10 |        0 |   99.4 |  208.6 |  208.6 |    50.0% |
| first-picker, → response                                    |      10 |        0 |  132.8 |  258.7 |  258.7 |     0.0% |
| first-picker, → settled                                     |      10 |        0 |  132.8 |  258.7 |  258.7 |     0.0% |
| first-picker, key → first app presentation                  |      10 |        0 |   99.4 |  208.6 |  208.6 |    50.0% |
| first-picker, longest gap with no frame before the response |      10 |        0 |   99.4 |  208.6 |  208.6 |    50.0% |
| picker, → first change                                      |      10 |        0 |   47.0 |   74.7 |   74.7 |   100.0% |
| picker, → response                                          |      10 |        0 |   47.0 |   74.7 |   74.7 |   100.0% |
| picker, → settled                                           |      10 |        0 |   47.0 |   74.7 |   74.7 |   100.0% |
| picker, key → first app presentation                        |      10 |        0 |   47.0 |   74.7 |   74.7 |   100.0% |
| picker, longest gap with no frame before the response       |      10 |        0 |   47.0 |   74.7 |   74.7 |   100.0% |
| profile, → first change                                     |      10 |        0 |  544.2 |  763.9 |  763.9 |     0.0% |
| profile, → response                                         |      10 |        0 | 2893.2 | 3248.0 | 3248.0 |     0.0% |
| profile, → settled                                          |      10 |        0 | 2893.2 | 3248.0 | 3248.0 |     0.0% |
| profile, key → first app presentation                       |      10 |        0 |   71.3 |   89.8 |   89.8 |   100.0% |
| profile, longest gap with no frame before the response      |      10 |        0 |  834.2 |  967.6 |  967.6 |     0.0% |
| first-home, → first change                                  |      10 |        0 |  279.2 |  412.9 |  412.9 |     0.0% |
| first-home, → response                                      |      10 |        0 |  609.9 |  813.3 |  813.3 |     0.0% |
| first-home, → settled                                       |      10 |        0 |  609.9 |  813.3 |  813.3 |     0.0% |
| first-home, key → first app presentation                    |      10 |        0 |   60.3 |  279.2 |  279.2 |    50.0% |
| first-home, longest gap with no frame before the response   |      10 |        0 |  183.5 |  433.8 |  433.8 |    10.0% |
| warm, → first change                                        |      10 |        0 | 1667.7 | 1855.8 | 1855.8 |     0.0% |
| warm, → response                                            |      10 |        0 | 3616.0 | 7781.8 | 7781.8 |     0.0% |
| warm, → settled                                             |      10 |        0 | 3616.0 | 7781.8 | 7781.8 |     0.0% |
| warm, key → first app presentation                          |      10 |        0 | 2868.3 | 5446.1 | 5446.1 |     0.0% |
| warm, longest gap with no frame before the response         |      10 |        0 | 2868.3 | 5446.1 | 5446.1 |     0.0% |
| first-warm, → first change                                  |      10 |        0 |  518.1 | 1688.0 | 1688.0 |     0.0% |
| first-warm, → response                                      |      10 |        0 | 1102.9 | 1912.4 | 1912.4 |     0.0% |
| first-warm, → settled                                       |      10 |        0 | 1102.9 | 1912.4 | 1912.4 |     0.0% |
| first-warm, key → first app presentation                    |      10 |        0 |  134.4 |  635.8 |  635.8 |    30.0% |
| first-warm, longest gap with no frame before the response   |      10 |        0 |  432.6 | 1401.4 | 1401.4 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 1963 frames, mean 73.4 ms (budget 6.06), slowest 20 mean 1082.4 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.5, 0.6, 0.5, 0.6.

## #4429 · Menu e páginas

| Measure (ms)                                             | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| -------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response           |       3 |        0 |  580.8 |  789.6 |  789.6 |     0.0% |
| open-menu, → first change                                |      18 |        0 |   61.4 |  294.5 |  294.5 |    72.2% |
| open-menu, → response                                    |      18 |        0 |  144.7 |  789.6 |  789.6 |     0.0% |
| open-menu, → settled                                     |      18 |        0 |  144.7 |  789.6 |  789.6 |     0.0% |
| open-menu, key → first app presentation                  |      18 |        0 |   61.3 |  294.5 |  294.5 |    77.8% |
| open-menu, longest gap with no frame before the response |      18 |        0 |   66.7 |  483.8 |  483.8 |    72.2% |
| menu-step, → first change                                |      45 |        0 |   57.4 |   93.5 |  283.8 |    95.6% |
| menu-step, → response                                    |      45 |        0 |  106.5 |  144.9 |  433.9 |    20.0% |
| menu-step, → settled                                     |      45 |        0 |  106.5 |  144.9 |  433.9 |    20.0% |
| menu-step, key → first app presentation                  |      45 |        0 |   57.4 |   93.5 |  283.8 |    95.6% |
| menu-step, longest gap with no frame before the response |      45 |        0 |   63.4 |   93.5 |  283.8 |    95.6% |
| page, → first change                                     |      15 |        0 |  390.0 |  901.0 |  901.0 |     0.0% |
| page, → response                                         |      15 |        0 | 2368.6 | 2619.4 | 2619.4 |     0.0% |
| page, → settled                                          |      15 |        0 | 2368.6 | 2619.4 | 2619.4 |     0.0% |
| page, key → first app presentation                       |      15 |        0 |  390.0 |  901.0 |  901.0 |     0.0% |
| page, longest gap with no frame before the response      |      15 |        0 |  934.3 | 1334.7 | 1334.7 |     0.0% |
| reversal, → first change                                 |       9 |        0 |   46.6 |   55.3 |   55.3 |   100.0% |
| reversal, → response                                     |       9 |        0 |   72.3 |   80.5 |   80.5 |   100.0% |
| reversal, → settled                                      |       9 |        0 |   72.3 |   80.5 |   80.5 |   100.0% |
| reversal, key → first app presentation                   |       9 |        0 |   36.0 |   50.5 |   50.5 |   100.0% |
| reversal, longest gap with no frame before the response  |       9 |        0 |  100.1 |  116.8 |  116.8 |    11.1% |
| redirect, → first change                                 |       3 |        0 |  258.1 |  269.9 |  269.9 |     0.0% |
| redirect, → response                                     |       3 |        0 | 1697.9 | 1774.9 | 1774.9 |     0.0% |
| redirect, → settled                                      |       3 |        0 | 1697.9 | 1774.9 | 1774.9 |     0.0% |
| redirect, key → first app presentation                   |       3 |        0 |    6.4 |    7.9 |    7.9 |   100.0% |
| redirect, longest gap with no frame before the response  |       3 |        0 |  917.6 |  984.3 |  984.3 |     0.0% |
| back, → first change                                     |       3 |        0 |  953.2 |  958.0 |  958.0 |     0.0% |
| back, → response                                         |       3 |        0 | 2426.1 | 2454.7 | 2454.7 |     0.0% |
| back, → settled                                          |       3 |        0 | 2426.1 | 2454.7 | 2454.7 |     0.0% |
| back, key → first app presentation                       |       3 |        0 |  953.2 |  958.0 |  958.0 |     0.0% |
| back, longest gap with no frame before the response      |       3 |        0 |  953.2 |  958.0 |  958.0 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 1082 frames, mean 41.8 ms (budget 6.06), slowest 11 mean 488.3 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.5, 0.5.

## #4429 · Mudar de destino no meio (a falha é um caso inválido: tela ainda preta)

| Measure (ms)                                            | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| ------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response          |       3 |        1 | 1477.6 |      — |      — |     0.0% |
| redirect, → first change                                |       9 |        1 |  397.9 |      — |      — |     0.0% |
| redirect, → response                                    |       9 |        1 | 1874.7 |      — |      — |     0.0% |
| redirect, → settled                                     |       9 |        1 | 1874.7 |      — |      — |     0.0% |
| redirect, key → first app presentation                  |       9 |        0 |   14.2 | 5567.1 | 5567.1 |    88.9% |
| redirect, longest gap with no frame before the response |       9 |        1 |  867.6 |      — |      — |     0.0% |
| back, → first change                                    |       9 |        0 |  940.1 | 1251.1 | 1251.1 |     0.0% |
| back, → response                                        |       9 |        0 | 2441.3 | 2513.8 | 2513.8 |     0.0% |
| back, → settled                                         |       9 |        0 | 2441.3 | 2513.8 | 2513.8 |     0.0% |
| back, key → first app presentation                      |       9 |        0 |  936.0 | 1573.3 | 1573.3 |     0.0% |
| back, longest gap with no frame before the response     |       9 |        0 |  962.2 | 1573.3 | 1573.3 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 721 frames, mean 43.2 ms (budget 6.06), slowest 8 mean 461.1 ms (budget 16.67).
Failures: redirect select #10 (unchanged).
Largest overlay offset from the median, per run (ms): 0.5, 0.6, 0.6.

## #4429 · Movimento reduzido, uma execução

| Measure (ms)                                             | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| -------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response           |       1 |        0 |  219.2 |  219.2 |  219.2 |     0.0% |
| open-menu, → first change                                |       6 |        0 |   65.8 |  152.5 |  152.5 |    83.3% |
| open-menu, → response                                    |       6 |        0 |  132.5 |  219.2 |  219.2 |     0.0% |
| open-menu, → settled                                     |       6 |        0 |  132.5 |  219.2 |  219.2 |     0.0% |
| open-menu, key → first app presentation                  |       6 |        0 |   65.8 |  152.5 |  152.5 |    83.3% |
| open-menu, longest gap with no frame before the response |       6 |        0 |   65.8 |  152.5 |  152.5 |    83.3% |
| menu-step, → first change                                |      15 |        0 |   55.7 |   88.3 |   88.3 |   100.0% |
| menu-step, → response                                    |      15 |        0 |  105.3 |  121.6 |  121.6 |    26.7% |
| menu-step, → settled                                     |      15 |        0 |  105.3 |  121.6 |  121.6 |    26.7% |
| menu-step, key → first app presentation                  |      15 |        0 |   55.7 |   88.3 |   88.3 |   100.0% |
| menu-step, longest gap with no frame before the response |      15 |        0 |   57.8 |   88.3 |   88.3 |   100.0% |
| page, → first change                                     |       5 |        0 |  397.7 |  557.2 |  557.2 |     0.0% |
| page, → response                                         |       5 |        0 | 2123.7 | 2342.8 | 2342.8 |     0.0% |
| page, → settled                                          |       5 |        0 | 2123.7 | 2342.8 | 2342.8 |     0.0% |
| page, key → first app presentation                       |       5 |        0 |  397.7 |  557.2 |  557.2 |     0.0% |
| page, longest gap with no frame before the response      |       5 |        0 | 1167.9 | 1401.5 | 1401.5 |     0.0% |
| reversal, → first change                                 |       3 |        0 |   45.9 |   46.7 |   46.7 |   100.0% |
| reversal, → response                                     |       3 |        0 |   71.7 |   79.7 |   79.7 |   100.0% |
| reversal, → settled                                      |       3 |        0 |   71.7 |   79.7 |   79.7 |   100.0% |
| reversal, key → first app presentation                   |       3 |        0 |   38.4 |   46.4 |   46.4 |   100.0% |
| reversal, longest gap with no frame before the response  |       3 |        0 |  116.8 |  116.8 |  116.8 |     0.0% |
| redirect, → first change                                 |       1 |        0 |  235.0 |  235.0 |  235.0 |     0.0% |
| redirect, → response                                     |       1 |        0 | 1102.7 | 1102.7 | 1102.7 |     0.0% |
| redirect, → settled                                      |       1 |        0 | 1102.7 | 1102.7 | 1102.7 |     0.0% |
| redirect, key → first app presentation                   |       1 |        0 |  769.0 |  769.0 |  769.0 |     0.0% |
| redirect, longest gap with no frame before the response  |       1 |        0 |  867.5 |  867.5 |  867.5 |     0.0% |
| back, → first change                                     |       1 |        0 |  934.1 |  934.1 |  934.1 |     0.0% |
| back, → response                                         |       1 |        0 | 2435.6 | 2435.6 | 2435.6 |     0.0% |
| back, → settled                                          |       1 |        0 | 2435.6 | 2435.6 | 2435.6 |     0.0% |
| back, key → first app presentation                       |       1 |        0 |  934.1 |  934.1 |  934.1 |     0.0% |
| back, longest gap with no frame before the response      |       1 |        0 | 1217.9 | 1217.9 | 1217.9 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 229 frames, mean 35.7 ms (budget 6.06), slowest 3 mean 471.5 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5.

## #4432 · Busca

| Measure (ms)                                              | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| --------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response            |       5 |        0 |  102.3 |  169.7 |  169.7 |    40.0% |
| key-move, → first change                                  |     115 |        0 |   54.9 |   71.8 |  174.9 |    98.3% |
| key-move, → response                                      |     115 |        0 |   82.6 |  116.5 |  191.6 |    90.4% |
| key-move, → settled                                       |     115 |        0 |   82.6 |  116.5 |  191.6 |    90.4% |
| key-move, key → first app presentation                    |     115 |        0 |   54.6 |   71.8 |  174.9 |    98.3% |
| key-move, longest gap with no frame before the response   |     115 |        0 |   54.9 |   71.8 |  174.9 |    98.3% |
| type, → first change                                      |      24 |        0 |  289.3 |  412.6 |  426.9 |     0.0% |
| type, → response                                          |      24 |        0 |  289.3 |  412.6 |  426.9 |     0.0% |
| type, → settled                                           |      24 |        0 |  635.1 | 1297.1 | 1310.7 |     0.0% |
| type, key → first app presentation                        |      24 |        0 |   84.3 |  101.3 |  102.9 |    87.5% |
| type, longest gap with no frame before the response       |      24 |        0 |  216.8 |  333.6 |  350.4 |     0.0% |
| erase, → first change                                     |       6 |        3 |  339.4 |      — |      — |     0.0% |
| erase, → response                                         |       6 |        0 |  296.3 |  339.4 |  339.4 |     0.0% |
| erase, → settled                                          |       6 |        0 |   96.2 |  339.4 |  339.4 |    50.0% |
| erase, key → first app presentation                       |       6 |        0 |   80.7 |   96.2 |   96.2 |   100.0% |
| erase, longest gap with no frame before the response      |       6 |        0 |  200.2 |  266.9 |  266.9 |     0.0% |
| clear, → first change                                     |       5 |        0 |  889.2 |  917.2 |  917.2 |     0.0% |
| clear, → response                                         |       5 |        0 |  889.2 |  917.2 |  917.2 |     0.0% |
| clear, → settled                                          |       5 |        0 |  955.9 |  983.9 |  983.9 |     0.0% |
| clear, key → first app presentation                       |       5 |        0 |   71.7 |   83.0 |   83.0 |   100.0% |
| clear, longest gap with no frame before the response      |       5 |        0 |  817.5 |  834.2 |  834.2 |     0.0% |
| to-results, → first change                                |       3 |        0 |   69.6 |   70.3 |   70.3 |   100.0% |
| to-results, → response                                    |       3 |        0 |   69.6 |   70.3 |   70.3 |   100.0% |
| to-results, → settled                                     |       3 |        0 |   69.6 |   70.3 |   70.3 |   100.0% |
| to-results, key → first app presentation                  |       3 |        0 |   69.6 |   70.3 |   70.3 |   100.0% |
| to-results, longest gap with no frame before the response |       3 |        0 |   69.6 |   70.3 |   70.3 |   100.0% |
| open-title, → first change                                |       3 |        0 |   79.1 |   86.1 |   86.1 |   100.0% |
| open-title, → response                                    |       3 |        0 | 2204.2 | 2216.7 | 2216.7 |     0.0% |
| open-title, → settled                                     |       3 |        0 | 2204.2 | 2216.7 | 2216.7 |     0.0% |
| open-title, key → first app presentation                  |       3 |        0 |   79.1 |   86.1 |   86.1 |   100.0% |
| open-title, longest gap with no frame before the response |       3 |        0 |  600.6 |  684.0 |  684.0 |     0.0% |
| back, → first change                                      |       3 |        0 | 1876.7 | 1989.4 | 1989.4 |     0.0% |
| back, → response                                          |       3 |        0 | 3061.2 | 3090.5 | 3090.5 |     0.0% |
| back, → settled                                           |       3 |        0 | 3061.2 | 3090.5 | 3090.5 |     0.0% |
| back, key → first app presentation                        |       3 |        0 |    9.6 |   41.5 |   41.5 |   100.0% |
| back, longest gap with no frame before the response       |       3 |        0 | 1301.4 | 1551.6 | 1551.6 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 691 frames, mean 36.5 ms (budget 6.06), slowest 7 mean 490.0 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.5, 0.6, 0.5, 0.5.

## #4432 · Digitação rápida

| Measure (ms)                                              | Samples | Failures |   p50 |    p95 |    Max | ≤ 100 ms |
| --------------------------------------------------------- | ------: | -------: | ----: | -----: | -----: | -------: |
| First measured command of each run, → response            |       3 |        0 | 561.5 |  609.5 |  609.5 |     0.0% |
| rapid-type, → first change                                |      12 |        0 | 296.6 |  723.0 |  723.0 |     0.0% |
| rapid-type, → response                                    |      12 |        0 | 275.1 |  609.5 |  609.5 |     0.0% |
| rapid-type, → settled                                     |      12 |        0 | 476.2 | 1076.6 | 1076.6 |     0.0% |
| rapid-type, key → first app presentation                  |      12 |        0 |  75.9 |  125.7 |  125.7 |    66.7% |
| rapid-type, longest gap with no frame before the response |      12 |        0 | 166.8 |  400.4 |  400.4 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 132 frames, mean 29.9 ms (budget 6.06), slowest 2 mean 137.2 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.5, 0.5.

## #4432 · Resultados

| Measure (ms)                                              | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| --------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response            |       3 |        0 |  367.9 |  401.9 |  401.9 |     0.0% |
| erase, → first change                                     |      12 |        3 |  443.4 |      — |      — |     0.0% |
| erase, → response                                         |      12 |        0 |  424.4 |  824.0 |  824.0 |     0.0% |
| erase, → settled                                          |      12 |        0 |  384.8 |  890.8 |  890.8 |     8.3% |
| erase, key → first app presentation                       |      12 |        0 |   86.3 |  109.8 |  109.8 |    66.7% |
| erase, longest gap with no frame before the response      |      12 |        0 |  333.7 |  750.8 |  750.8 |     0.0% |
| clear, → first change                                     |       3 |        0 |  804.5 |  818.1 |  818.1 |     0.0% |
| clear, → response                                         |       3 |        0 |  804.5 |  818.1 |  818.1 |     0.0% |
| clear, → settled                                          |       3 |        0 |  804.5 |  818.1 |  818.1 |     0.0% |
| clear, key → first app presentation                       |       3 |        0 |   70.5 |   84.0 |   84.0 |   100.0% |
| clear, longest gap with no frame before the response      |       3 |        0 |  734.0 |  734.1 |  734.1 |     0.0% |
| to-results, → first change                                |       9 |        0 |   76.1 |   86.0 |   86.0 |   100.0% |
| to-results, → response                                    |       9 |        0 |   76.1 |   86.0 |   86.0 |   100.0% |
| to-results, → settled                                     |       9 |        0 |   76.1 |   86.0 |   86.0 |   100.0% |
| to-results, key → first app presentation                  |       9 |        0 |   76.1 |   86.0 |   86.0 |   100.0% |
| to-results, longest gap with no frame before the response |       9 |        0 |   76.1 |   86.0 |   86.0 |   100.0% |
| open-title, → first change                                |       9 |        0 |  106.8 |  119.0 |  119.0 |    33.3% |
| open-title, → response                                    |       9 |        0 | 2121.0 | 2831.1 | 2831.1 |     0.0% |
| open-title, → settled                                     |       9 |        0 | 2121.0 | 2831.1 | 2831.1 |     0.0% |
| open-title, key → first app presentation                  |       9 |        0 |  106.8 |  119.0 |  119.0 |    33.3% |
| open-title, longest gap with no frame before the response |       9 |        0 |  800.8 |  901.0 |  901.0 |     0.0% |
| back, → first change                                      |       9 |        0 | 1849.8 | 2172.1 | 2172.1 |     0.0% |
| back, → response                                          |       9 |        0 | 3002.2 | 3216.5 | 3216.5 |     0.0% |
| back, → settled                                           |       9 |        0 | 3002.2 | 3216.5 | 3216.5 |     0.0% |
| back, key → first app presentation                        |       9 |        0 |   15.9 |   58.6 |   58.6 |   100.0% |
| back, longest gap with no frame before the response       |       9 |        0 | 1384.7 | 1868.6 | 1868.6 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 895 frames, mean 43.4 ms (budget 6.06), slowest 9 mean 644.4 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.6, 0.5, 0.6.

## #4435 · Páginas de título e abas

| Measure (ms)                                                | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| ----------------------------------------------------------- | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response              |       8 |        0 | 2202.2 | 2344.7 | 2344.7 |     0.0% |
| open-film, → first change                                   |      12 |        0 |  325.2 |  464.2 |  464.2 |     0.0% |
| open-film, → response                                       |      12 |        0 | 2244.4 | 3228.5 | 3228.5 |     0.0% |
| open-film, → settled                                        |      12 |        0 | 2244.4 | 3228.5 | 3228.5 |     0.0% |
| open-film, key → first app presentation                     |      12 |        0 |  325.2 |  464.2 |  464.2 |     0.0% |
| open-film, longest gap with no frame before the response    |      12 |        0 |  767.5 | 1167.8 | 1167.8 |     0.0% |
| back, → first change                                        |      24 |        0 |  954.9 | 2270.4 | 2479.1 |     0.0% |
| back, → response                                            |      24 |        0 | 2502.7 | 3516.1 | 4647.0 |     0.0% |
| back, → settled                                             |      24 |        0 | 2502.7 | 3516.1 | 4647.0 |     0.0% |
| back, key → first app presentation                          |      24 |        0 |  351.8 | 1051.3 | 1109.2 |    33.3% |
| back, longest gap with no frame before the response         |      24 |        0 |  954.9 | 1668.4 | 1768.4 |     0.0% |
| button-move, → first change                                 |      32 |        0 |   96.9 | 1496.2 | 1709.6 |    53.1% |
| button-move, → response                                     |      32 |        0 |  293.1 | 1763.2 | 2293.5 |    37.5% |
| button-move, → settled                                      |      32 |        0 |  293.1 | 1763.2 | 2293.5 |    37.5% |
| button-move, key → first app presentation                   |      32 |        0 |   62.9 |  135.8 |  298.6 |    87.5% |
| button-move, longest gap with no frame before the response  |      32 |        0 |  116.8 |  967.6 | 1101.1 |    40.6% |
| tab-focus, → first change                                   |      16 |        0 |  565.4 |  904.2 |  904.2 |     0.0% |
| tab-focus, → response                                       |      16 |        0 |  565.4 |  904.2 |  904.2 |     0.0% |
| tab-focus, → settled                                        |      16 |        0 |  565.4 |  904.2 |  904.2 |     0.0% |
| tab-focus, key → first app presentation                     |      16 |        0 |   29.4 |  116.4 |  116.4 |    93.8% |
| tab-focus, longest gap with no frame before the response    |      16 |        0 |  153.1 |  400.4 |  400.4 |    12.5% |
| tab-open, → first change                                    |      16 |        0 |  482.1 | 1921.9 | 1921.9 |     0.0% |
| tab-open, → response                                        |      16 |        0 | 1275.2 | 2079.3 | 2079.3 |     0.0% |
| tab-open, → settled                                         |      16 |        0 | 1522.9 | 2856.2 | 2856.2 |     0.0% |
| tab-open, key → first app presentation                      |      16 |        0 |   31.0 |  111.6 |  111.6 |    93.8% |
| tab-open, longest gap with no frame before the response     |      16 |        0 |  283.6 |  634.0 |  634.0 |     0.0% |
| tab-reversal, → first change                                |       4 |        0 |  317.1 |  413.0 |  413.0 |     0.0% |
| tab-reversal, → response                                    |       4 |        0 |  295.4 |  505.9 |  505.9 |     0.0% |
| tab-reversal, → settled                                     |       4 |        0 |  295.4 |  505.9 |  505.9 |     0.0% |
| tab-reversal, key → first app presentation                  |       4 |        0 |   11.7 |   81.3 |   81.3 |   100.0% |
| tab-reversal, longest gap with no frame before the response |       4 |        0 |   83.4 |  133.5 |  133.5 |    50.0% |
| open-series, → first change                                 |      12 |        0 |  319.9 |  407.5 |  407.5 |     0.0% |
| open-series, → response                                     |      12 |        0 | 2021.6 | 2251.0 | 2251.0 |     0.0% |
| open-series, → settled                                      |      12 |        0 | 2021.6 | 2251.0 | 2251.0 |     0.0% |
| open-series, key → first app presentation                   |      12 |        0 |  288.1 |  390.8 |  390.8 |     0.0% |
| open-series, longest gap with no frame before the response  |      12 |        0 |  817.5 |  917.6 |  917.6 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 4737 frames, mean 83.1 ms (budget 6.06), slowest 48 mean 564.1 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.6, 0.5, 0.5, 0.6, 0.5, 0.5, 0.6, 0.5.

## #4438 · Listas

| Measure (ms)                                               | Samples | Failures |     p50 |     p95 |     Max | ≤ 100 ms |
| ---------------------------------------------------------- | ------: | -------: | ------: | ------: | ------: | -------: |
| First measured command of each run, → response             |       3 |        0 |   110.6 |   128.9 |   128.9 |    33.3% |
| grid-move, → first change                                  |      18 |        0 |    77.2 |    94.7 |    94.7 |   100.0% |
| grid-move, → response                                      |      18 |        0 |   111.3 |   128.9 |   128.9 |    11.1% |
| grid-move, → settled                                       |      18 |        0 |   111.3 |   128.9 |   128.9 |    11.1% |
| grid-move, key → first app presentation                    |      18 |        0 |    77.2 |    94.7 |    94.7 |   100.0% |
| grid-move, longest gap with no frame before the response   |      18 |        0 |    77.2 |    94.7 |    94.7 |   100.0% |
| scroll-down, → first change                                |      15 |        0 |    57.9 |   112.5 |   112.5 |    86.7% |
| scroll-down, → response                                    |      15 |        0 |   889.4 |   900.3 |   900.3 |     0.0% |
| scroll-down, → settled                                     |      15 |        0 |   889.4 |   900.3 |   900.3 |     0.0% |
| scroll-down, key → first app presentation                  |      15 |        0 |    57.9 |   112.5 |   112.5 |    86.7% |
| scroll-down, longest gap with no frame before the response |      15 |        0 |   367.0 |   383.7 |   383.7 |     0.0% |
| scroll-up, → first change                                  |      15 |        0 |    54.5 |    62.8 |    62.8 |   100.0% |
| scroll-up, → response                                      |      15 |        0 |   885.2 |   956.0 |   956.0 |    20.0% |
| scroll-up, → settled                                       |      15 |        0 |   885.2 |   956.0 |   956.0 |    20.0% |
| scroll-up, key → first app presentation                    |      15 |        0 |    54.5 |    62.8 |    62.8 |   100.0% |
| scroll-up, longest gap with no frame before the response   |      15 |        0 |   367.0 |   383.7 |   383.7 |    20.0% |
| rapid, → first change                                      |       6 |        0 |    62.6 |   131.9 |   131.9 |    66.7% |
| rapid, → response                                          |       6 |        0 |   630.3 |   655.0 |   655.0 |     0.0% |
| rapid, → settled                                           |       6 |        0 |   630.3 |   655.0 |   655.0 |     0.0% |
| rapid, key → first app presentation                        |       6 |        0 |    44.7 |    54.4 |    54.4 |   100.0% |
| rapid, longest gap with no frame before the response       |       6 |        0 |   367.0 |   383.7 |   383.7 |     0.0% |
| open-title, → first change                                 |       3 |        0 |   338.8 |   360.0 |   360.0 |     0.0% |
| open-title, → response                                     |       3 |        0 |  2260.3 |  3095.0 |  3095.0 |     0.0% |
| open-title, → settled                                      |       3 |        0 |  2260.3 |  3095.0 |  3095.0 |     0.0% |
| open-title, key → first app presentation                   |       3 |        0 |   338.8 |   360.0 |   360.0 |     0.0% |
| open-title, longest gap with no frame before the response  |       3 |        0 |   817.5 |   900.9 |   900.9 |     0.0% |
| return, → first change                                     |       3 |        0 |  1811.7 |  2063.6 |  2063.6 |     0.0% |
| return, → response                                         |       3 |        0 |  2479.1 |  2730.9 |  2730.9 |     0.0% |
| return, → settled                                          |       3 |        0 |  2479.1 |  2730.9 |  2730.9 |     0.0% |
| return, key → first app presentation                       |       3 |        0 |    78.2 |   186.4 |   186.4 |    66.7% |
| return, longest gap with no frame before the response      |       3 |        0 |  1234.6 |  1451.5 |  1451.5 |     0.0% |
| hold-down, → first change                                  |       6 |        0 |    71.6 |    88.2 |    88.2 |   100.0% |
| hold-down, → response                                      |       6 |        0 |  1293.4 |  1437.0 |  1437.0 |     0.0% |
| hold-down, → settled                                       |       6 |        0 |  1293.4 |  1437.0 |  1437.0 |     0.0% |
| hold-down, release → settled                               |       6 |        0 | -1708.4 | -1565.3 | -1565.3 |   100.0% |
| hold-down, key → first app presentation                    |       6 |        0 |    71.6 |    88.2 |    88.2 |   100.0% |
| hold-down, longest gap with no frame before the response   |       6 |        0 |   350.4 |   367.1 |   367.1 |     0.0% |
| more, → first change                                       |       3 |        0 |    88.0 |    89.0 |    89.0 |   100.0% |
| more, → response                                           |       3 |        0 |  1531.8 |  1622.9 |  1622.9 |     0.0% |
| more, → settled                                            |       3 |        0 |  1531.8 |  1622.9 |  1622.9 |     0.0% |
| more, key → first app presentation                         |       3 |        0 |    88.0 |    89.0 |    89.0 |   100.0% |
| more, longest gap with no frame before the response        |       3 |        0 |   967.7 |  1017.7 |  1017.7 |     0.0% |
| hold-up, → first change                                    |       3 |        0 |    46.0 |    69.1 |    69.1 |   100.0% |
| hold-up, → response                                        |       3 |        0 |  1430.8 |  1437.1 |  1437.1 |     0.0% |
| hold-up, → settled                                         |       3 |        0 |  1430.8 |  1437.1 |  1437.1 |     0.0% |
| hold-up, release → settled                                 |       3 |        0 | -1571.9 | -1563.7 | -1563.7 |   100.0% |
| hold-up, key → first app presentation                      |       3 |        0 |    46.0 |    69.1 |    69.1 |   100.0% |
| hold-up, longest gap with no frame before the response     |       3 |        0 |   450.5 |   467.2 |   467.2 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 1785 frames, mean 34.2 ms (budget 6.06), slowest 18 mean 356.1 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.6, 0.6, 0.6.

## #4441 · Ajustes

| Measure (ms)                                                 | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| ------------------------------------------------------------ | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response               |       2 |        0 |   44.4 |   49.8 |   49.8 |   100.0% |
| settings-move, → first change                                |      30 |        0 |   44.4 |   53.3 |   69.1 |   100.0% |
| settings-move, → response                                    |      30 |        0 |   48.2 |  878.1 |  892.6 |    93.3% |
| settings-move, → settled                                     |      30 |        0 |   48.2 |  878.1 |  892.6 |    93.3% |
| settings-move, key → first app presentation                  |      30 |        0 |   44.4 |   53.3 |   69.1 |   100.0% |
| settings-move, longest gap with no frame before the response |      30 |        0 |   44.8 |  367.0 |  367.0 |    93.3% |
| open-setting, → first change                                 |       4 |        0 |   69.2 |   74.8 |   74.8 |   100.0% |
| open-setting, → response                                     |       4 |        0 | 1967.5 | 1988.0 | 1988.0 |     0.0% |
| open-setting, → settled                                      |       4 |        0 | 1967.5 | 1988.0 | 1988.0 |     0.0% |
| open-setting, key → first app presentation                   |       4 |        0 |   69.2 |   74.8 |   74.8 |   100.0% |
| open-setting, longest gap with no frame before the response  |       4 |        0 | 1318.0 | 1318.0 | 1318.0 |     0.0% |
| choose, → first change                                       |      24 |        0 |   75.7 |   86.5 |   86.9 |   100.0% |
| choose, → response                                           |      24 |        0 |  142.4 |  159.0 |  159.8 |     0.0% |
| choose, → settled                                            |      24 |        0 |  142.4 |  159.0 |  159.8 |     0.0% |
| choose, key → first app presentation                         |      24 |        0 |   75.7 |   86.5 |   86.9 |   100.0% |
| choose, longest gap with no frame before the response        |      24 |        0 |   75.8 |   86.5 |   86.9 |   100.0% |
| back, → first change                                         |       2 |        0 |  245.4 |  333.2 |  333.2 |     0.0% |
| back, → response                                             |       2 |        0 | 1963.8 | 2034.9 | 2034.9 |     0.0% |
| back, → settled                                              |       2 |        0 | 1963.8 | 2034.9 | 2034.9 |     0.0% |
| back, key → first app presentation                           |       2 |        0 |  245.4 |  333.2 |  333.2 |     0.0% |
| back, longest gap with no frame before the response          |       2 |        0 | 1318.0 | 1318.0 | 1318.0 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 359 frames, mean 17.1 ms (budget 6.06), slowest 4 mean 99.0 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.6, 0.5.

## #4447 · Perfil e conta

| Measure (ms)                                                 | Samples | Failures |    p50 |    p95 |    Max | ≤ 100 ms |
| ------------------------------------------------------------ | ------: | -------: | -----: | -----: | -----: | -------: |
| First measured command of each run, → response               |       3 |        0 |  273.5 |  275.7 |  275.7 |     0.0% |
| picker-move, → first change                                  |      18 |        0 |   59.0 |  225.6 |  225.6 |    83.3% |
| picker-move, → response                                      |      18 |        0 |   59.0 |  275.7 |  275.7 |    83.3% |
| picker-move, → settled                                       |      18 |        0 |   59.0 |  275.7 |  275.7 |    83.3% |
| picker-move, key → first app presentation                    |      18 |        0 |   59.0 |  225.6 |  225.6 |    83.3% |
| picker-move, longest gap with no frame before the response   |      18 |        0 |   59.0 |  225.6 |  225.6 |    83.3% |
| picker-rapid, → first change                                 |       3 |        0 |   57.9 |   65.6 |   65.6 |   100.0% |
| picker-rapid, → response                                     |       3 |        0 |   41.8 |   66.0 |   66.0 |   100.0% |
| picker-rapid, → settled                                      |       3 |        0 |   41.8 |   66.0 |   66.0 |   100.0% |
| picker-rapid, key → first app presentation                   |       3 |        0 |   41.8 |   66.0 |   66.0 |   100.0% |
| picker-rapid, longest gap with no frame before the response  |       3 |        0 |  150.1 |  150.2 |  150.2 |     0.0% |
| enter-profile, → first change                                |       3 |        0 |  663.7 |  673.0 |  673.0 |     0.0% |
| enter-profile, → response                                    |       3 |        0 | 3008.7 | 3016.1 | 3016.1 |     0.0% |
| enter-profile, → settled                                     |       3 |        0 | 3008.7 | 3016.1 | 3016.1 |     0.0% |
| enter-profile, key → first app presentation                  |       3 |        0 |   89.1 |   96.5 |   96.5 |   100.0% |
| enter-profile, longest gap with no frame before the response |       3 |        0 |  834.1 | 1034.4 | 1034.4 |     0.0% |
| open-menu, → first change                                    |       3 |        0 |  207.1 |  360.3 |  360.3 |     0.0% |
| open-menu, → response                                        |       3 |        0 |  551.0 |  677.3 |  677.3 |     0.0% |
| open-menu, → settled                                         |       3 |        0 |  551.0 |  677.3 |  677.3 |     0.0% |
| open-menu, key → first app presentation                      |       3 |        0 |   93.4 |  200.6 |  200.6 |    66.7% |
| open-menu, longest gap with no frame before the response     |       3 |        0 |  233.6 |  317.0 |  317.0 |     0.0% |
| menu-step, → first change                                    |       3 |        0 |   76.0 |   79.4 |   79.4 |   100.0% |
| menu-step, → response                                        |       3 |        0 |  123.6 |  126.1 |  126.1 |     0.0% |
| menu-step, → settled                                         |       3 |        0 |  123.6 |  126.1 |  126.1 |     0.0% |
| menu-step, key → first app presentation                      |       3 |        0 |   76.0 |   79.4 |   79.4 |   100.0% |
| menu-step, longest gap with no frame before the response     |       3 |        0 |   76.0 |   79.4 |   79.4 |   100.0% |
| switcher, → first change                                     |       9 |        0 |  385.1 |  753.1 |  753.1 |     0.0% |
| switcher, → response                                         |       9 |        0 | 1790.5 | 1868.2 | 1868.2 |     0.0% |
| switcher, → settled                                          |       9 |        0 | 1790.5 | 1868.2 | 1868.2 |     0.0% |
| switcher, key → first app presentation                       |       9 |        0 |  312.6 |  629.4 |  629.4 |     0.0% |
| switcher, longest gap with no frame before the response      |       9 |        0 | 1490.0 | 1490.4 | 1490.4 |     0.0% |
| switcher-move, → first change                                |      36 |        0 |   38.4 |   50.2 |   52.8 |   100.0% |
| switcher-move, → response                                    |      36 |        0 |   41.6 |   70.6 |   77.5 |   100.0% |
| switcher-move, → settled                                     |      36 |        0 |   41.6 |   70.6 |   77.5 |   100.0% |
| switcher-move, key → first app presentation                  |      36 |        0 | 4137.8 | 8030.9 | 8037.5 |     0.0% |
| switcher-move, longest gap with no frame before the response |      36 |        0 |   41.6 |   70.6 |   77.5 |   100.0% |
| keep-profile, → first change                                 |       9 |        0 |   83.3 |   91.0 |   91.0 |   100.0% |
| keep-profile, → response                                     |       9 |        0 |  350.5 |  383.9 |  383.9 |     0.0% |
| keep-profile, → settled                                      |       9 |        0 |  350.5 |  383.9 |  383.9 |     0.0% |
| keep-profile, key → first app presentation                   |       9 |        0 |  195.3 |  245.8 |  245.8 |     0.0% |
| keep-profile, longest gap with no frame before the response  |       9 |        0 |  195.3 |  245.8 |  245.8 |     0.0% |
| open-you, → first change                                     |       3 |        0 |  315.4 |  330.4 |  330.4 |     0.0% |
| open-you, → response                                         |       3 |        0 | 2484.2 | 2533.1 | 2533.1 |     0.0% |
| open-you, → settled                                          |       3 |        0 | 2484.2 | 2533.1 | 2533.1 |     0.0% |
| open-you, key → first app presentation                       |       3 |        0 |  315.4 |  330.4 |  330.4 |     0.0% |
| open-you, longest gap with no frame before the response      |       3 |        0 | 1134.5 | 1184.5 | 1184.5 |     0.0% |
| open-settings, → first change                                |       3 |        0 |  149.9 |  180.1 |  180.1 |     0.0% |
| open-settings, → response                                    |       3 |        0 | 2127.8 | 2151.9 | 2151.9 |     0.0% |
| open-settings, → settled                                     |       3 |        0 | 2127.8 | 2151.9 | 2151.9 |     0.0% |
| open-settings, key → first app presentation                  |       3 |        0 |   25.7 |   33.2 |   33.2 |   100.0% |
| open-settings, longest gap with no frame before the response |       3 |        0 | 1101.1 | 1101.1 | 1101.1 |     0.0% |
| open-account, → first change                                 |       3 |        0 |   76.9 |   78.4 |   78.4 |   100.0% |
| open-account, → response                                     |       3 |        0 | 2345.8 | 2363.1 | 2363.1 |     0.0% |
| open-account, → settled                                      |       3 |        0 | 2345.8 | 2363.1 | 2363.1 |     0.0% |
| open-account, key → first app presentation                   |       3 |        0 |   76.9 |   78.4 |   78.4 |   100.0% |
| open-account, longest gap with no frame before the response  |       3 |        0 | 1017.7 | 1034.4 | 1034.4 |     0.0% |
| back, → first change                                         |       3 |        0 |  349.9 |  367.4 |  367.4 |     0.0% |
| back, → response                                             |       3 |        0 | 2286.0 | 2340.1 | 2340.1 |     0.0% |
| back, → settled                                              |       3 |        0 | 2286.0 | 2340.1 | 2340.1 |     0.0% |
| back, key → first app presentation                           |       3 |        0 |  349.9 |  367.4 |  367.4 |     0.0% |
| back, longest gap with no frame before the response          |       3 |        0 | 1284.7 | 1301.4 | 1301.4 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 1027 frames, mean 46.9 ms (budget 6.06), slowest 11 mean 770.4 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.5, 0.6.

## #4450 · Sessões

| Measure (ms)                                                | Samples | Failures |   p50 |   p95 |   Max | ≤ 100 ms |
| ----------------------------------------------------------- | ------: | -------: | ----: | ----: | ----: | -------: |
| First measured command of each run, → response              |       3 |        0 |  85.2 |  85.4 |  85.4 |   100.0% |
| session-move, → first change                                |      24 |        0 |  73.9 |  85.6 |  87.1 |   100.0% |
| session-move, → response                                    |      24 |        0 |  77.9 | 906.1 | 909.0 |    87.5% |
| session-move, → settled                                     |      24 |        0 |  77.9 | 906.1 | 909.0 |    87.5% |
| session-move, key → first app presentation                  |      24 |        0 |  73.9 |  85.6 |  87.1 |   100.0% |
| session-move, longest gap with no frame before the response |      24 |        0 |  77.9 | 367.0 | 367.0 |    87.5% |
| open-session, → first change                                |       9 |        0 | 102.4 | 118.3 | 118.3 |    44.4% |
| open-session, → response                                    |       9 |        0 | 308.8 | 347.0 | 347.0 |     0.0% |
| open-session, → settled                                     |       9 |        0 | 308.8 | 347.0 | 347.0 |     0.0% |
| open-session, key → first app presentation                  |       9 |        0 | 102.4 | 118.3 | 118.3 |    44.4% |
| open-session, longest gap with no frame before the response |       9 |        0 | 216.8 | 233.6 | 233.6 |     0.0% |
| back, → first change                                        |       9 |        0 | 307.2 | 373.8 | 373.8 |     0.0% |
| back, → response                                            |       9 |        0 | 307.2 | 373.8 | 373.8 |     0.0% |
| back, → settled                                             |       9 |        0 | 307.2 | 373.8 | 373.8 |     0.0% |
| back, key → first app presentation                          |       9 |        0 | 307.2 | 373.8 | 373.8 |     0.0% |
| back, longest gap with no frame before the response         |       9 |        0 | 307.2 | 373.8 | 373.8 |     0.0% |

Frame cost proxy (UI thread start → RenderThread done, gfxinfo): 539 frames, mean 22.6 ms (budget 6.06), slowest 6 mean 131.2 ms (budget 16.67).
Failures: none.
Largest overlay offset from the median, per run (ms): 0.5, 0.6, 0.6.
