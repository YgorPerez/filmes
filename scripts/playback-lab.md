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

À parte, com FFmpeg (FFV1, VP9, Opus), ffprobe e Chromium do Playwright instalados, rode `pnpm --filter frontend run playback:browser`. O script cria e confere as duas referências, converte para WebM sem legendas, reproduz em memória com áudio silenciado e apaga os arquivos no fim. Os dois comandos Node escrevem JSON no terminal. Só o segundo usa relógio real.

## Resultado de 30/12/2026

Base 1c4899a3, Node 24.21.0, referência `fixture-25-v1` de 2 s, 160 × 96 a 25 fps. O instante zero é o Play no roteiro e o primeiro quadro na referência. Os controles sintéticos compartilham posições de mídia. Cada observador tem seu próprio relógio em ms.

- Controle limpo com zero alarmes em cinco verificações, 50 quadros, dois pulsos e duas legendas simuladas. O áudio tem blocos de 5 ms e tolerância de sincronismo de 20 ms.
- Controle degradado com congelamento de 160 ms aos 320 ms, quatro IDs repetidos, perda do segundo tom e legendas 150 ms atrasadas. Aos 800 ms os alvos adicionais de calibração detectaram divisão na linha 16 e imagem preta. A conferência de cobertura aceitou ambos os fluxos completos. A interrupção do PCM e a ausência de amostras deixaram os respectivos resultados inconclusivos.
- No roteiro web, seis observações para sete intenções. A troca cancelada descartou o retorno tardio. A recuperação manteve áudio original sem PT-BR aos 800 ms com erro zero. Pausa silenciosa e rejeição de uma opção marcada como dublada foram controles separados. A qualidade fixa rejeitou 72 no lugar de 96 no comparador sintético. As janelas inventadas de 600 s servem apenas para testar os limites de início de até 8 s e espera abaixo de 6 s.
- No Chromium 156.0.8078.4, os contadores superior e inferior no canvas coincidiram com a referência nos 50/50 quadros de cada controle, com tolerância de 10 ms no tempo de mídia. O navegador informou zero descartes. Os quatro IDs ausentes no degradado já faltavam na fonte. O primeiro ensaio registrou 17 alertas de callback no limpo. A versão 2 preserva os alertas de chegada em `callback` e mede `content` com os contadores e o tempo de mídia. Uma lacuna de amostragem ou divergência entre bordas impede concluir sobre o conteúdo. O teste injeta um atraso de 120 ms no callback.
- Na nova rodada, 14 alertas de callback em cada controle. Em tempo de mídia, zero congelamentos no limpo e quatro repetições por 160 ms no degradado aos 320 ms. A calibração compara os IDs com a fonte, inclusive os defeitos conhecidos.
- O Web Audio decodificou o mesmo WebM em contexto offline, sem envio aos alto-falantes. No limpo detectou os dois tons aos 520 e 1520 ms. No degradado faltaram os 100 ms do segundo tom. Ambos deram 95976 das 96000 amostras esperadas por canal (faltaram 0,5 ms). O veredito dos marcadores vale só para as janelas cobertas. A cobertura integral fica inconclusiva. A decodificação independente não mede a saída do player nem o sincronismo na apresentação.
- Leitura do canvas em 13,3 e 10,5 ms acumulados (limpo e degradado). Duração sem/com leitura de 2066,7/2049,1 ms e 2043,5/2043,4 ms. Uma rodada em ordem fixa não estima impacto causal. CPU, memória e temperatura dos clientes seguem sem medição.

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

## Rodada integrada offline (#5736)

Na raiz, rode `node scripts/lab-integration/index.ts 5736`. Troque 5736 pelo ticket em teste. Requer Node 24, pnpm, workspace instalado, FFmpeg com libx264 e os codecs acima, ffprobe, Chrome e Chromium do Playwright locais. Só usa a conta inventada do e2e. Não baixa mídia. O comando chama `pnpm --filter frontend run playback:browser` e o Playwright desktop com um worker e só `lab-finder.e2e.ts`.

- Na primeira vez, instala os controles sintéticos em `FILMES_LAB_LIBRARY` (padrão `~/.cache/filmes/lab-library`) e o Playwright compila o site. A linha `provision` mede apenas a instalação ou verificação da mídia. Para medir a rodada quente, com a mesma compilação já pronta e atual, rode `E2E_BUILT=1 node scripts/lab-integration/index.ts 5736`. Sem essa variável, o relógio da rodada inclui a compilação. Para selecionar mudanças, passe os caminhos relativos à raiz, um por linha, em `FILMES_LAB_CHANGED`. Caminho desconhecido seleciona tudo.
- Leia o JSON por linha. `first` mostra a primeira resposta, com margem de 2 s para entrega dentro de um minuto. Espere `done` para entregar. Saída 0 indica aprovação da seleção, 1 indica falha e 2 indica pendência ou prazo excedido. Uma nova sessão repete observações incompletas. Se faltar um insumo, corrija-o e rode de novo.
- As cenas precisam estar instaladas no cache compartilhado. Fora do teste, com a pasta de aquisição verificada de [Cenas naturais](lab-scenes/README.md) em `LAB`, importe uma vez com `node --input-type=module -e "import {installLibrary} from './scripts/lab-library/index.ts'; import {sceneManifest} from './scripts/lab-scenes/index.ts'; installLibrary({version:1,entries:sceneManifest}, process.env.LAB)"`. A rodada confere os arquivos, sem inferir reprodução dessas cenas.
- Para comparar builds, aponte `FILMES_LAB_PAIRS` para um array JSON local de objetos com os campos de `Trial` e `Measurement` de [lab-regression](lab-regression/index.ts), em ordem de execução, para uma única jornada, máquina e estado de cache. Use três controles da base, três pares sem gravação, três com gravação e, se houver interferência, três pares sem gravação novamente. Inverta a ordem no segundo par de cada série. Cada observação exige uma janela inteira de 600 s. Os clipes de 2 s não a preenchem.
- Para limpar tickets resolvidos, acrescente seus números depois do ticket ativo. A linha `cleanup` mostra os relatórios preservados. O banco local em `~/finder-lab-recordings` guarda um bloco por quadro do vídeo sintético no canvas do Finder desde o primeiro, com índice de um byte e RGBA de 160 × 176. O sucesso apaga os blocos. Falhas saem na manutenção por resolução, cinco dias ou limite de 20 GB, as mais antigas primeiro. Nunca anexe o banco. Biblioteca e gravações têm limites separados de 20 GB.

### Calibração local de 30/12/2026

Na base e063fab95 com 4c88caf66, a instalação sintética em cache vazio levou 787 ms (1.805.007 bytes). Duas rodadas quentes concluíram em 32,01 e 32,29 s. Na segunda, a conferência da biblioteca levou 2,4 ms. O Finder apresentou 50/50 quadros gravados por controle. O canvas mede a saída de software. Os contadores, a divisão e o dano nos índices 8–11, 20 e 32 já estavam na decodificação independente do MP4 degradado. Nenhuma falha adicional de imagem. O PCM da fonte degradada teve perda no canal central e desvio de 40 ms.

| Controle  | Início sem / com / novamente sem gravação (ms) | Diferença no último quadro (ms) | Início HLS ao vivo (ms) |
| --------- | ---------------------------------------------- | ------------------------------- | ----------------------- |
| Limpo     | 106,8 / 127,2 / 110,5                          | +9,8                            | 435,0                   |
| Degradado | 351,1 / 358,0 / 355,6                          | +11,3                           | 679,9                   |

A rede degradada atrasou a primeira resposta de mídia em 250 ms. O HLS usa o segmento sintético do e2e. A captura ultrapassou a variação entre as duas execuções sem gravação em ambos os controles. Use as repetições sem gravação para tempo. O êxito limpo descartou 5.632.050 bytes. A releitura dos blocos observados do degradado reproduziu a classificação de fonte. O resultado geral ficou pendente por falta das cenas e dos pares completos. Faltam medições de recursos dos builds, áudio de saída, painel e outros clientes.

### Biblioteca completa e comparação de 600 s (#5736)

Antes da primeira rodada completa em cada máquina, rode `node scripts/lab-integration/media.ts` na raiz com libx265 e zscale disponíveis, além dos requisitos acima. O instalador reaproveita o par SDR de 1080p a 25 fps e gera os 18 vídeos restantes. Importe as cenas conforme a instrução acima. Na rodada quente, confira as linhas `library` e `scenes`. A primeira exige os dois controles de cada perfil SDR e PQ, de 720p a 2160p, inclusive a transição 24–60, os três WAV, os dois VTT e os dois MP4 derivados. A segunda exige os três cortes da ISS e a fala da Apollo 11. A verificação lê tamanhos e SHA-256. A reprodução instrumentada continua restrita aos dois derivados.

Na IT-LT-87, o complemento sintético levou 56,88 s para instalar com FFmpeg 7.0.2. O cache passou a conter 3.835.009 bytes sintéticos e 8.278.809 bytes da NASA, 31 arquivos de mídia. A aquisição e a geração ocorreram antes da medição quente. Com o acervo completo, a resposta final saiu em 48,49 s. Passaram biblioteca, PCM, cenas, Finder e navegador. Só a comparação dos builds ficou pendente (saída 2). O Finder gravou 50/50 quadros por controle. O início sem, com e novamente sem captura levou 222,4 / 253,3 / 178,2 ms no limpo e 410,8 / 540,7 / 428,0 ms no degradado. O custo de 129,9 ms no degradado excedeu a variação de 17,2 ms entre as rodadas sem gravação.

### Coletar pares reais no Finder web (#5738)

Na raiz, em Linux com leitura de `/proc` dos processos do Chrome, escolha uma saída nova fora do repositório. A coleta usa apenas builds locais de teste confiáveis, a fixture do e2e e o HLS sintético do repositório. O comando integrado de 60 s apenas lê o arquivo. Nunca inicia a coleta.

```sh
export FILMES_LAB_PAIRS="$(mktemp -d)/pares.json"
node scripts/lab-integration/collect.ts smoke 5736 frontend/.output frontend/.output
```

O teste curto usa duas sessões gravadas da mesma build, uma por posição. Cada janela dura 12 s. A saída 2 com `short-window` é esperada. Na IT-LT-87 com a build 33b0891c52c8 e mídia 5cb234c6cf75, as sessões mediram início de 492,5 e 460,1 ms, espera de 128,9 e 136,2 ms, CPU de 47,4% e 54,7%, pico de 1088,4 e 1090,6 MiB e tráfego de 162,2 e 163,6 kbit/s. As duas ficaram incompletas. Não use esses valores para decidir regressão.

Para a comparação longa, prepare dois diretórios `.output` distintos e estáveis de builds locais do e2e, com `server/index.mjs` e `public`. Aponte `BASE` e `CANDIDATA` para eles. Reserve a mesma máquina sem outra carga por pelo menos 150 minutos de observação, ou 210 se a gravação interferir, mais a preparação de cada tentativa. A coleta não sobrescreve arquivos.

```sh
export FILMES_LAB_PAIRS="$(mktemp -d)/pares.json"
node scripts/lab-integration/collect.ts full 5736 "$BASE" "$CANDIDATA"
FILMES_LAB_CHANGED=scripts/lab-regression node scripts/lab-integration/index.ts 5736
```

O processo confere SHA-256 da mídia e das builds, recusa builds idênticas no modo longo e salva cada observação em ordem. O identificador de sessão aleatório vale só para aquela máquina e execução. Cada tentativa inicia um servidor da fixture e Chrome headless novos, com cache HTTP frio e service workers bloqueados. O cache do sistema operacional permanece compartilhado.

O início vai do clique ao primeiro quadro com mudança de pixels e sinal no Web Audio antes do ganho zero. A janela seguinte mede a espera entre eventos `waiting` e `playing`. Lacunas de observação invalidam a janela. A cada 500 ms, o coletor consulta o tempo de CPU dos processos do navegador por CDP e soma o RSS de `/proc`. Um núcleo ocupado vale 100%. O pico amostrado pode contar páginas compartilhadas mais de uma vez. A banda usa bytes dos corpos das respostas HLS concluídas por tempo de medição, incluindo o enchimento inicial do buffer. Na fase gravada, só os quadros do vídeo sintético de 160 × 90 vão para o armazenamento local, em JPEG desde o primeiro quadro. A coleta mede desempenho e não confirma automaticamente defeitos funcionais ou saída física.

### Retomada após falha de amostragem (#5820)

Na execução de `091212394`, dez janelas de 600 s terminaram e a 11ª falhou com `resource-gap`. A menção a `media-observation` vinha do trecho de código exibido pelo Playwright. A causa específica da lacuna continua desconhecida e a comparação permanece pendente. Preserve o arquivo parcial. Nunca complete a série com janelas de outra sessão.

Na próxima coleta, `resource-missing` indica uma leitura perdida e traz o tempo desde a última leitura válida ou o início até a primeira falha. Se todas as leituras chegaram, `resource-interval` indica o maior intervalo acima de 2 s. Os dois tempos saem em milissegundos arredondados para cima, limitados a 999999 ms.

Antes de repetir, confira na IT-LT-87 as lanes ativas, builds, testes, outras coletas, CPU, memória livre e pressão de disco no Linux. Adie se houver disputa por recursos. Valide primeiro o comando curto acima. Só com a máquina reservada para a duração completa, repita a comparação inteira do #5736 desde os controles, com as mesmas builds e mídia e um arquivo novo.

### Reprodução em duas máquinas (#5737, 30/12/2026)

Para repetir no PowerShell, ponha Node 24.21.0 e o par FFmpeg/ffprobe 7.0.2 no início do `PATH` da sessão. Na ygor-note, o FFmpeg 9.0.2 gerou o primeiro SDR 1080p25 com `color_primaries` e `color_transfer` desconhecidos, segundo as duas versões do ffprobe. O verificador recusou o arquivo com `video-format`. A versão 7.0.2 (Gyan Essentials) passou sem alterar a validação.

1. Prepare a biblioteca completa como acima. Use uma pasta temporária vazia em `$env:LAB` para adquirir e importar as cenas antes dos testes. A instalação sintética inteira levou 191,86 s na ygor-note, em parte simultânea à compilação. Os 56,88 s da IT-LT-87 cobrem só o complemento.
2. Na raiz da lane, com `E2E_BUILT`, `FILMES_LAB_CHANGED` e `FILMES_LAB_PAIRS` ausentes, rode `node scripts/lab-integration/index.ts 5737` para compilar e exercitar a fixture. Confira se o Playwright concluiu antes de reutilizar a compilação.
3. Rode `$env:E2E_BUILT = '1'` e repita o comando. Leia `first` para o prazo de 60 s e aguarde `done`, inclusive se houver repetição. Para identificar a compilação local, use `node --input-type=module -e "import {buildDigest} from './scripts/lab-integration/collect.ts'; console.log(buildDigest('frontend/.output'))"`.

No Windows, confira a revisão com `pnpm --filter frontend exec playwright --version`. Se faltar o Chromium do workspace, instale-o antes da rodada com `$env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'` e `pnpm --filter frontend exec playwright install chromium --only-shell`. A revisão 1243 sozinha deixou `browser-error` com código 1. O Playwright 1.64.0 usou a 1248 (156.0.8078.4) para o WebM e o Chrome 159.0.8154.113 instalado para o Finder.

Na primeira tentativa quente com as ferramentas corretas, o Finder iniciou em 1.253,3 ms, pausou em 25,5 ms, buscou 30 s em 20,4 ms e apresentou 720p após a troca em 1.389,9 ms. Parou em 114,1 ms e cancelou outra consulta em 122,2 ms antes de apresentar vídeo. A recuperação levou 159,8 ms, com áudio original em inglês e sem legenda opcional em português.

| ygor-note | Início VOD sem / com / de novo sem captura (ms) | Quadros nas três fases | Custo de início / variação sem captura (ms) | Custo no último quadro / variação (ms) | Início HLS (ms) |
| --------- | ----------------------------------------------- | ---------------------- | ------------------------------------------- | -------------------------------------- | --------------- |
| Limpo     | 754,0 / 730,8 / 563,2                           | 49 / 49 / 48           | −23,2 / 190,8                               | +15,7 / 193,7                          | 1.022,2         |
| Degradado | 825,4 / 807,6 / 928,9                           | 49 / 48 / 48           | −17,8 / 103,5                               | −16,1 / 79,6                           | 1.277,2         |

O degradado recebeu um atraso de 250 ms por execução. A diferença de contagem marcou interferência nele. Use a repetição sem captura para os tempos. As diferenças negativas estão dentro da variação observada. O controle limpo perdeu o índice 1 e o degradado perdeu 1 e 4 na gravação. A releitura retornou `capture-gap` nos dois. Os índices ausentes impedem concluir sobre esses quadros. Houve lacunas mesmo sem gravar, e a causa segue aberta.

| Evidência             | IT-LT-87 ([#5749](https://github.com/YgorPerez/filmes/pull/5749))                         | ygor-note (Windows 10.0.26200, quatro processadores lógicos)                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Revisão               | Rodada completa documentada em `d625157`. Coleta curta em `0912123`, build `33b0891c52c8` | `5e2c9da28`, build `89dd2deb102e`, pnpm 12.10.1                                                                                            |
| Biblioteca verificada | 31 arquivos, 12.113.818 bytes                                                             | Mesmos totais. Controles básicos em 22,7 ms. Cenas só conferidas por tamanho e hash                                                        |
| Prazo quente          | Conclusão em 48,49 s                                                                      | Primeira resposta em 58,01 s e fim em 204,97 s com repetição (58,41 e 205,61 s desde a chamada pelo PowerShell)                            |
| WebM isolado          | Ambos 50/50                                                                               | Ambos 50/50, limpo aprovado e falha esperada na fonte degradada                                                                            |
| Finder VOD            | Ambos 50/50. Captura degradada acrescentou 129,9 ms para 17,2 ms de variação              | 49/50 e 48/50. Na repetição, 48/50 em ambos. Faltaram 0 e 2 no limpo, 1 e 4 no degradado                                                   |
| Defeitos              | Fonte degradada nos índices 8–11, 20 e 32. PCM com perda e desvio de 40 ms                | Mesmos índices e falhas de PCM. Nenhum dano extra nos quadros medidos                                                                      |
| Retenção              | Sucesso descartado, fonte degradada reproduzida na calibração                             | Quatro capturas incompletas na rodada válida, 21.739.713 bytes. Com as tentativas de preparação, dez gravações reabertas, 54.180.321 bytes |
| Saída 2               | Faltam pares completos                                                                    | Faltam pares e cobertura no Finder. A repetição marcou interferência nos dois controles                                                    |

Os IDs locais da primeira tentativa válida são `8f3e8ecf-c5a9-4930-871e-ffae74fbc2b9` e `fa335fc3-17c1-4dbf-9dd5-3c4b93db8fce`. Na repetição, `ba15dbd7-3945-4ec8-ac99-aa7fd0bd1f62` e `d67f6ec2-3861-464c-9b04-e22254333a80`. Aplique a limpeza por resolução descrita acima quando fechar #5737.

O prazo vale para a primeira resposta. Os tempos entre máquinas não decidem regressão. A coleta longa fica na IT-LT-87. A ygor-note não oferece o RSS via `/proc` exigido pelo coletor. As duas janelas de 12 s da IT-LT-87 continuam insuficientes para avaliar a espera em 600 s.

Investigue primeiro a entrega dos callbacks no Chrome. Reserve aparelho só para mudança ou falha exclusiva do decodificador, foco, desempenho ou saída física que ele permita medir. O canvas cobre software. Áudio e vídeo digitais exigem medição da saída autorizada. Painel e alto-falantes exigem observação física. A inspeção da TCL segue cancelada. Redmi e Fire Stick passam exclusivamente pelo `devq`, respeitando #5688. Nenhum aparelho ou emulador foi usado.
