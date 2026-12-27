# Finder no celular · Abertura e primeiro comando ([#4425](https://github.com/YgorPerez/filmes/issues/4425))

**No celular sem login, nenhum toque chegou à tela certa em até 100 ms.** No Redmi Note 11 Pro, tocar em "Sobre o Finder" acende o botão em 51 ms (mediana), mas a página só aparece em 271 ms. Voltar leva 147 ms. Nenhum comando foi ignorado ou contado duas vezes. O perfil com login, que abre no Início, ainda não foi medido: as três tentativas de entrar por código expiraram sem confirmação.

Esta é a linha de base do celular para o [#4418](https://github.com/YgorPerez/filmes/issues/4418), medida antes de qualquer otimização. O método é o do Fire Stick no [#4407](https://github.com/YgorPerez/filmes/issues/4407), adaptado ao toque.

## O que se mede

Cada tentativa vai do dedo descer (ou de Voltar ser apertado) até o primeiro quadro apresentado em que a região do comando já está como no fim da tentativa:

- **Com login** (rota pronta, ainda sem dados): a barra de abas com a aba tocada escolhida. A primeira tentativa toca em Explorar; depois vêm as abas em turno e quatro arrastos no Início.
- **Sem login**: o título da página. Tocar em "Sobre o Finder" tem de mostrar o título "Sobre o Finder"; Voltar, o de Entrar. O resto da página fica de fora porque a checagem de versão chega depois pela rede, e isso é prontidão, não resposta.

Fora isso, cada tentativa registra a primeira mudança da região (o botão acender), a tela inteira parada (prontidão completa), o maior intervalo sem quadro do app entre o comando e a resposta, e a CPU da thread do JavaScript. Uma tentativa cuja região termina como começou conta como comando ignorado. Um toque contado duas vezes empilharia duas páginas "Sobre", e o Voltar seguinte terminaria na mesma página, o que também apareceria como ignorado.

A abertura conta a partir do `am start -W`: o primeiro quadro do app no vídeo, a tela desenhada como fica, a tela parada e o `TotalTime` do Android. Uma abertura fria para o app e parte da tela inicial. Uma morna sai para a tela inicial com o app vivo e volta.

## Como reproduzir

Aparelho: Redmi Note 11 Pro, LineageOS 16 (`lineage_viva-userdebug 16 BP2A.250605.031.A2`), 1080 × 2400 a 440 dpi, tela a 120 Hz (o SurfaceFlinger informou 8,33 ms em todas as aberturas), escala de animação padrão, Wi-Fi, carregando. App: `cloud.temestudo.finder` 1140 (`1.2.0-beta.61`), o APK público do canal de teste, SHA-256 `12efd08c5d7819acdba2a06bdb9b57099e92f845c42d3ae2190de6867c0e1fea`. Sem login, instalado do zero. Coleta em 27/12/2026, das 13h45 às 13h58.

1. Abra o app em Entrar (sem login) ou no Início (com login).
2. `node packages/finder/phone-latency-run.ts record <pasta> cold|warm [--signed-out] [--no-video]`. Ele compila um tocador com o SDK do Android, grava a tela e anda a rota de `phonePlan` em `packages/finder/phone-latency.ts`.
3. `node packages/finder/phone-latency-run.ts analyze <pasta>` julga cada tentativa, e `report <pasta>...` junta as aberturas.

A rota sem login: abrir, esperar 1,5 s e então oito vezes "Sobre o Finder" e Voltar. Cada toque dura 50 ms. Depois de cada comando vêm 1,2 s de espera e uma leitura do `dumpsys SurfaceFlinger --latency` da camada do app, do `dumpsys gfxinfo <pacote> framestats` e do `schedstat` de cada thread do app. Foram cinco aberturas frias e cinco mornas alternadas com vídeo, e uma de cada sem vídeo.

O vídeo mostra a tela do aparelho e fica só neste PC, fora do repositório.

## Como os relógios se encontram

- **O toque.** O tocador manda MotionEvents pelo `InputManagerGlobal`, o caminho do `input tap`, e anota o relógio monotônico de cada um. Voltar entra como KeyEvent pelo mesmo caminho. O `agent-device` não dá a hora de um toque, por isso o tocador usa o adb.
- **O quadro.** `screenrecord --bugreport` escreve a hora de cada quadro por cima da imagem. No retrato, o texto cai sobre o relógio da barra de status e não se lê. Gravando num quadrado de 1200 × 1200, a tela fica no meio a 540 × 1200 e o relógio do gravador cai na faixa preta da esquerda. É a fonte do Fire Stick em 1,25 vez: reduzida a 80%, os dígitos de `tv-latency.ts` a leem. A mediana da diferença entre o relógio e o tempo do vídeo põe cada quadro no relógio monotônico. Em cada abertura, todos os quadros menos o primeiro foram lidos, e nenhum ficou a mais de 0,6 ms da mediana.
- **A apresentação.** Como no Fire Stick, cada quadro gravado leva a apresentação da camada do app que ele mostra (`matchPresents`).

**O gravador perde quadros.** Das 485 apresentações do app no 1,2 s depois de cada comando, 179 (37%) não viraram quadro gravado. O relatório dá o limite de baixo: a primeira apresentação depois do quadro gravado anterior. Para a página "Sobre", ele fica de 1 a 5 ms abaixo; para Voltar, 17 ms.

**A gravação não custou nada que se meça.** Da tecla ou do toque à primeira apresentação do app: 66,2 ms na mediana com vídeo (160 comandos) e 67,9 ms sem vídeo (32). O p95 foi de 148,6 e 150,3 ms. Ao contrário do Fire Stick, a gravação não atrasou a resposta.

**O toque de verdade ficou de fora.** A injeção entra no despacho de entrada do Android. Ela não passa pela tela sensível ao toque nem pelo driver dela, cujo atraso esta medida não inclui.

## Linha de base sem login

Tempos em ms a partir do comando. "Até o título" é a resposta certa: a página nomeada na tela.

| Medida                                                | Amostras | Falhas |   p50 |   p95 | Máximo | ≤ 100 ms |
| ----------------------------------------------------- | -------: | -----: | ----: | ----: | -----: | -------: |
| Fria: `am start` → primeiro quadro (`TotalTime`)      |        6 |      0 | 250,0 | 274,0 |  274,0 |       0% |
| Fria: `am start` → Entrar desenhada e parada          |        5 |      0 | 816,5 | 856,7 |  856,7 |       0% |
| Morna: `am start` → primeiro quadro (`TotalTime`)     |        6 |      0 |  49,0 |  68,0 |   68,0 |     100% |
| Morna: `am start` → Entrar desenhada e parada         |        5 |      0 | 398,6 | 408,8 |  408,8 |       0% |
| Fria: primeiro toque, até o botão acender             |        5 |      0 |  54,7 |  60,0 |   60,0 |     100% |
| Fria: primeiro toque, até o título                    |        5 |      0 | 274,6 | 284,1 |  284,1 |       0% |
| Morna: primeiro toque, até o botão acender            |        5 |      0 |  93,6 | 107,2 |  107,2 |      80% |
| Morna: primeiro toque, até o título                   |        5 |      0 | 272,6 | 298,8 |  298,8 |       0% |
| Toques seguintes, até o botão acender, fria           |       35 |      0 |  51,2 |  72,0 |   72,6 |     100% |
| Toques seguintes, até o botão acender, morna          |       35 |      0 |  54,3 |  66,3 |   70,0 |     100% |
| Toques seguintes, até o título, fria                  |       35 |      0 | 270,9 | 296,0 |  296,4 |       0% |
| Toques seguintes, até o título, morna                 |       35 |      0 | 264,0 | 285,6 |  288,3 |       0% |
| Voltar, até o título de Entrar, fria                  |       40 |      0 | 147,4 | 174,2 |  177,3 |       0% |
| Voltar, até o título de Entrar, morna                 |       40 |      0 | 137,9 | 152,8 |  168,4 |       0% |
| Toque, maior intervalo sem quadro até o título, fria  |       35 |      0 | 216,6 | 249,9 |  249,9 |        — |
| Voltar, maior intervalo sem quadro até o título, fria |       40 |      0 | 130,7 | 157,5 |  160,6 |        — |
| Toque, a página toda parada, morna (com a checagem)   |       35 |      0 | 280,3 | 551,5 | 1287,5 |        — |

**Nada foi ignorado nem duplicado.** Nos 170 comandos, cada toque abriu "Sobre" uma vez e cada Voltar voltou a Entrar. O primeiro toque depois da abertura não foi mais lento que os outros até o título. Na abertura morna, ele acendeu o botão mais tarde (93,6 ms contra uns 52).

**Onde vão os 270 ms.** Em cada toque, o app apresenta um quadro em uns 15 ms: o botão aceso, com 6 a 20 ms de thread de UI. Depois disso nenhum quadro sai por uns 140 ms. É o tempo em que o JavaScript monta a página, e a thread dele trabalha uns 120 ms por toque. O quadro seguinte chega em uns 157 ms e passa 80 a 92 ms na thread de UI, criando as views nativas da página. A página só aparece na apresentação desse quadro, uns 105 ms depois de ele começar. Voltar segue o mesmo padrão, menor: o primeiro quadro começa em 38 a 51 ms e passa 41 a 64 ms na thread de UI, com uns 48 ms de JavaScript. O atraso está na montagem da página, no JavaScript e na thread de UI. A entrada do toque não pesa.

## Custo dos quadros

Pelo `gfxinfo`, cada quadro custa a thread de UI do começo da entrada até entregar o quadro, mais a RenderThread do começo ao fim, sem as esperas por buffer. As duas rodam uma depois da outra no mesmo quadro, mas são tempo de relógio em cada thread: uma preempção conta como trabalho. Então isto é um teto da CPU do quadro, e um proxy. A thread do JavaScript fica de fora e aparece por tentativa, acima. A GPU só aparece pelo quanto ela termina depois da entrega (mediana de 5,7 ms, máximo de 7,6 nos toques), o que é espera, não trabalho medido. Quadros com flag (primeiro desenho, quadro pulado) ficam de fora.

| Quadros por tipo de tentativa | Quadros | Média (ms) | Mais lentos (1%) | Média deles (ms) | 165 FPS médio (≤ 6,06 ms) | 60 FPS 1% low (≤ 16,67 ms) |
| ----------------------------- | ------: | ---------: | ---------------: | ---------------: | ------------------------- | -------------------------- |
| Abertura                      |      76 |       19,3 |                1 |             89,7 | acima                     | acima                      |
| Primeiro toque                |     114 |       18,5 |                2 |            116,0 | acima                     | acima                      |
| Toques seguintes              |     260 |       41,1 |                3 |            111,9 | acima                     | acima                      |
| Voltar                        |     192 |       35,8 |                2 |             93,7 | acima                     | acima                      |

São poucos quadros por comando porque a página entra de uma vez, sem animação. Ainda assim o proxy fica três a sete vezes acima das duas metas, e o maior quadro é o que monta a página na thread de UI.

## Situação por métrica

| Métrica                                       | Sem login                                             | Com login                        |
| --------------------------------------------- | ----------------------------------------------------- | -------------------------------- |
| Resposta certa em até 100 ms em 95%           | Aberta: 0% dos toques e de Voltar                     | Aberta: sem dado                 |
| Primeiro comando (ignorado, duplicado, tempo) | Medido: nenhum ignorado ou duplicado; 275 ms frio     | Aberta: sem dado                 |
| Abertura fria e morna, prontidão              | Medida                                                | Aberta: sem dado                 |
| 165 FPS médio, computacional                  | Aberta: proxy de 18,5 a 41,1 ms                       | Aberta: sem dado                 |
| 60 FPS 1% low, computacional                  | Aberta: proxy de 89,7 a 116,0 ms                      | Aberta: sem dado                 |
| Maior intervalo sem quadro                    | Medido: 217 ms no toque, 131 ms em Voltar (p50, frio) | Aberta: sem dado                 |
| Toques e gestos contínuos separados           | Toques e Voltar; sem gesto contínuo nesta rota        | Rota pronta (arrastos), sem dado |
| Relógio, custo da gravação, incerteza         | Atendido                                              | Mesmo método                     |
| Regressões                                    | Não se aplica: nenhuma mudança no app                 | Não se aplica                    |

## O que fica aberto

- Nenhuma meta de resposta foi atingida no celular. O que se mediu foi a tela sem login, que é a primeira de quem instala o app. O fluxo de quem usa o app todo dia (Início, abas e arrastos) espera um login no celular. A rota e a análise dele já estão em `phonePlan` e no `analyze`, e as regiões da barra de abas são uma estimativa até a primeira gravação com login.
- A causa nos toques é a montagem da página no JavaScript e na thread de UI, e o caminho do candidato é encurtá-la. Testar um candidato pede um APK com a mesma identidade e assinatura do 1140 (ou duas compilações novas, a linha de base e a candidata, na mesma identidade) e a rota acima em aberturas alternadas. Este PC não tem a chave de lançamento, e um APK de depuração não serve de comparação. Fica para o próximo passo.
- A medida é da camada do app. Ela não mede a luz no painel nem o atraso da tela sensível ao toque.
