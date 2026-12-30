# Laboratório de reprodução (#5709)

## Reproduzir na raiz

Com Node 24 e o workspace instalado, rode `pnpm exec vp test run scripts/playback-lab.test.ts` e `node scripts/playback-lab.ts`. Sem as seis linhas do teste Android, cada par ausente ou inválido fica inconclusivo. Para incluí-las, use o projeto Android já gerado com SDK e dependências locais. O teste roda na JVM.

```sh
set -e
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PLAYBACK_LAB_ROWS="$work/rows"
(cd packages/finder/android && ./gradlew --offline -PfinderNoEngine :finder-device:testDebugUnitTest --tests '*.AndroidPlaybackTraceTest' --rerun)
node scripts/playback-lab.ts "$PLAYBACK_LAB_ROWS"
```

À parte, com FFmpeg (FFV1, VP9, Opus), ffprobe e Chromium do Playwright instalados, rode `node frontend/scripts/playback-browser.ts`. O script cria e confere as duas referências, converte para WebM sem legendas, reproduz em memória com áudio silenciado e apaga os arquivos no fim. Os dois comandos Node escrevem JSON no terminal. Só o segundo usa relógio real.

## Resultado de 30/12/2026

Base 1c4899a3, Node 24.21.0, referência `fixture-25-v1` de 2 s, 160 × 96 a 25 fps. O instante zero é o Play no roteiro e o primeiro quadro na referência. Os controles sintéticos compartilham posições de mídia. Cada observador tem seu próprio relógio em ms.

- Controle limpo com zero alarmes em cinco verificações, 50 quadros, dois pulsos e duas legendas simuladas. O áudio tem blocos de 5 ms e tolerância de sincronismo de 20 ms.
- Controle degradado com congelamento de 160 ms aos 320 ms, quatro IDs repetidos, perda do segundo tom e legendas 150 ms atrasadas. Aos 800 ms os alvos adicionais de calibração detectaram divisão na linha 16 e imagem preta. A conferência de cobertura aceitou ambos os fluxos completos. A interrupção do PCM e a ausência de amostras deixaram os respectivos resultados inconclusivos.
- No roteiro web, seis observações para sete intenções. A troca cancelada descartou o retorno tardio. A recuperação manteve áudio original sem PT-BR aos 800 ms com erro zero. Pausa silenciosa e rejeição de uma opção marcada como dublada foram controles separados. A qualidade fixa rejeitou 72 no lugar de 96 no comparador sintético. As janelas inventadas de 600 s servem apenas para testar os limites de início de até 8 s e espera abaixo de 6 s.
- No Chromium 156.0.8078.4, os contadores superior e inferior no canvas coincidiram com a referência nos 50/50 quadros de cada controle, com tolerância de 10 ms no tempo de mídia. O navegador informou zero descartes. Os quatro IDs ausentes no degradado já faltavam na fonte. A cadência dos callbacks marcou um congelamento de 176,7 ms (erro de +16,7 ms) e 17 alertas de irregularidade no **limpo**. O agendamento dos callbacks impede atribuir esses alertas ao vídeo ou ao painel.
- Leitura do canvas em 16,0 e 11,2 ms acumulados (limpo e degradado). Duração sem/com leitura de 2085,7/2043,6 ms e 2048,2/2046,1 ms. Uma rodada em ordem fixa não estima impacto causal. CPU, memória e temperatura dos clientes seguem sem medição.

## Cobertura por cliente

| Cliente                | Evidência e build do teste              | Limite e próxima verificação                                           |
| ---------------------- | --------------------------------------- | ---------------------------------------------------------------------- |
| Celular                | Robolectric `unit-test` e web `offline` | Medir no Redmi via devq                                                |
| PC                     | Desktop web `offline`                   | Aguardar janela exclusiva do Windows para captura do processo          |
| Web                    | `offline` e canvas do Chromium acima    | Medir aba isolada do Finder com áudio                                  |
| Android TV / Google TV | Robolectric `unit-test`                 | Projeção e áudio sem autorização de captura. Inspeção da TCL cancelada |
| Fire TV                | Robolectric `unit-test`                 | Aguardar #5688 via devq                                                |
| Navegador de TV        | Receptor simulado `offline`             | Medir no receptor                                                      |
| Chromecast             | Receptor simulado `offline`             | Saída do receptor indisponível                                         |
| Stremio Desktop e Web  | Sem build observado                     | Aguardar a reserva Windows para ambos                                  |

Nos três perfis Android o roteiro registrou zero e quatro descartes injetados, com foco simulado em 32 ms nas TVs. Os callbacks e os números de recursos da JVM são inventados. O canvas mede pixels de um elemento de vídeo isolado. Nenhum build de produto foi medido. A matriz deixa esses IDs nulos e a cobertura de produto em zero. As oito duplas planejadas para arquivo direto, duas ordens e caches frio e quente ficam sem comparação. Conversão, troca e Play natural nos produtos continuam pendentes. Nenhum resultado certifica apresentação física, alto-falante ou painel.
