# Finder na TV · Da tecla ao anel no lugar fixo ([#4407](https://github.com/YgorPerez/filmes/issues/4407))

**Nenhuma das 108 setas simples pôs o anel no título certo do lugar fixo em até 100 ms.** No Fire Stick AFTSS, a mediana foi de 246 ms e o p95 de 1.871 ms, com 4 setas sem resposta na janela. Esta é a linha de base do [#4406](https://github.com/YgorPerez/filmes/issues/4406), medida antes de qualquer otimização.

Em todas as 104 setas respondidas, o anel saiu do lugar fixo e foi para o pôster vizinho antes de o título novo chegar ao lugar. Em 102 delas, as palavras do título novo apareceram sobre a imagem do anterior. É o quadro que o #4406 descreve: o anel ao lado, e a imagem antiga ainda no lugar.

**Compare com a coluna "Sem espelho" da seção abaixo, não com a linha de base de 27/12.** No dia 27 provavelmente havia um espelho de tela ligado no Stick, e a rota foi repetida sem ele no [#4823](https://github.com/YgorPerez/filmes/issues/4823). A conclusão é a mesma: nenhuma seta chegou a 100 ms.

## Repetição sem o espelho ([#4823](https://github.com/YgorPerez/filmes/issues/4823))

Um espelho de tela (`scrcpy`, 1280 px, 60 fps) ficou ligado no Stick das 12h25 de 27/12 até perto das 2h de 28/12. Se foi o mesmo processo o tempo todo, ele rodava durante a coleta abaixo, que não conferiu isso. A repetição foi em 28/12/2026, das 4h57 às 5h24, com seis aberturas com vídeo e duas sem. Nenhum `scrcpy.Server` rodava no Stick antes nem depois de cada uma. App: `cloud.temestudo.finder.debug`, versionCode 1144, SHA-256 `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`, em `speed-profile`. A rota e o julgamento são os mesmos.

Tempos em ms, da tecla descer. Cada célula traz p50 / p95. O traço quer dizer que o p95 cai numa falha ou que a coleta de 27/12 não publicou o número.

| Medida                                          | Amostras | 27/12, com espelho |       Sem espelho | Falhas, antes → agora | ≤ 100 ms, agora |
| ----------------------------------------------- | -------: | -----------------: | ----------------: | --------------------: | --------------: |
| Primeira seta depois de abrir                   |        6 |      299,8 / 404,3 |     552,9 / 677,9 |                 0 → 0 |              0% |
| Toques à direita                                |       48 |          279,1 / — |     214,1 / 296,2 |                 4 → 0 |              0% |
| Toques à esquerda                               |       54 |    217,9 / 1.002,5 |     169,7 / 233,1 |                 0 → 0 |              0% |
| Todas as setas simples, primeira incluída       |      108 |    246,0 / 1.871,0 |     194,6 / 491,9 |                 4 → 0 |              0% |
| Limite de baixo das setas simples               |      108 |    234,3 / 1.871,0 |     192,2 / 491,9 |                 4 → 0 |              0% |
| Setas simples, até a imagem pronta              |      108 |    570,4 / 2.104,8 |     381,3 / 821,4 |                 4 → 0 |              0% |
| Toques em rajada (150 ms)                       |       72 |          310,0 / — |     168,4 / 211,5 |                24 → 1 |              0% |
| Para cima e para baixo                          |       30 |    434,9 / 1.175,6 |     183,8 / 254,3 |                 0 → 0 |              0% |
| Seta segurada, da última repetição até assentar |       12 |    592,3 / 1.061,7 |     246,0 / 804,5 |                 0 → 0 |           33,3% |
| Seta segurada, da soltura até assentar          |       12 |    587,9 / 1.058,8 |     243,7 / 802,6 |                 0 → 0 |           33,3% |
| Abertura, do OK no perfil até o Início assentar |        6 |  2.639,3 / 3.252,7 | 2.024,6 / 2.134,3 |                 0 → 0 |              0% |
| Primeira apresentação do app, com vídeo (proxy) |      108 |           68,8 / — |      48,7 / 109,4 |                     — |           94,4% |
| Primeira apresentação do app, sem vídeo (proxy) |       36 |           52,8 / — |      48,9 / 141,5 |                     — |           94,4% |

- **A pior seta simples levou 678 ms, e foi a primeira de uma abertura.** Fora as primeiras, a pior levou 377 ms. As travas de 1,4 s e as setas sem resposta não voltaram em nenhuma das seis aberturas com vídeo. Sem vídeo, uma seta (a segunda de uma abertura) ficou 1.012 ms sem quadro novo.
- **A primeira seta é a exceção: ficou mais lenta**, com 492 a 678 ms contra 243 a 404 ms em 27/12. A segunda seta foi estável, de 149 a 175 ms. O motivo da diferença não foi investigado.
- **O anel ainda sai do lugar antes do título**, nas 108 setas, e nas 108 as palavras novas aparecem sobre a imagem antiga.
- **Rajadas.** As 24 terminaram no título certo. Um toque, dos 72, não teve o anel no lugar fixo.
- **Seta segurada.** À direita (1,5 s), as seis assentaram entre 58 e 246 ms depois da última repetição, dentro da meta de 350 ms. À esquerda (0,8 s, logo depois de voltar da página do título), nenhuma: de 437 a 805 ms.
- **Gravar não mudou a mediana da primeira apresentação** (48,7 ms com vídeo, 48,9 sem). O atraso de 16 ms descrito abaixo não apareceu.
- **O gravador perdeu 574 das 4.337 apresentações** (13%), contra 24% em 27/12.
- **OK** abriu a página do título em foco nas seis aberturas, e Voltar devolveu o foco a ele, conferido nos quadros, a olho.

**O que esta comparação não prova.** As duas coletas diferem no espelho, na versão do app (1139 e 1144), na hora e nos títulos da Casa. Ela troca a linha de base, mas não mede quanto da diferença é do espelho.

As seções abaixo descrevem a coleta de 27/12.

## O que se mede

Para cada seta, o tempo vai da tecla descer até o primeiro quadro apresentado que tem, ao mesmo tempo:

- o anel nas quatro bordas do cartão no lugar fixo (x de 212 a 1088 e y de 115 a 617 em 1080p, em toda fileira do Início);
- as palavras sob o cartão iguais às do título que a seta pretendia.

A imagem pronta conta à parte: é o primeiro desses quadros em que o miolo do cartão já é o do título novo. A primeira mudança qualquer na tela também conta à parte, e só serve de referência.

Assim um quadro cai em uma de três classes. Anel no vizinho, com o cartão antigo no lugar: ainda não respondeu. Anel no lugar, com as palavras novas sobre a imagem antiga: respondeu, imagem velha. Anel, palavras e imagem do título novo: imagem pronta. Uma tela que termina a janela igual ao começo conta como falha, porque toda seta da rota move o foco.

## Como reproduzir

Aparelho: AFTSS, Fire OS 7.7.1.8 (Android 9), saída 1920 × 1080 a 59,94 Hz (modo 2), escala de animação padrão. App: `cloud.temestudo.finder.debug`, versionCode 1139 (`1.2.0-beta.60-trial3963`), SHA-256 do APK `22f5d181577c43f64819566f3de257fc36dd0fa0012e22cff0338901f5bdaf28`, sem depuração. Perfil Ygor, com a Casa real. A coleta foi em 27/12/2026, das 12h48 às 13h02.

1. Abra o app no seletor de perfis com o perfil em foco (`agent-device open cloud.temestudo.finder.debug --relaunch`).
2. Rode `node packages/finder/tv-latency-run.ts record <pasta>`. Ele compila um apertador de teclas com o SDK do Android, grava a tela com `screenrecord --bugreport` a 960 × 540 e anda a rota de `launchPlan` em `packages/finder/tv-latency.ts`. `--no-video` anda a mesma rota sem gravar.
3. `node packages/finder/tv-latency-run.ts analyze <pasta>` julga cada tentativa, e `report <pasta>...` junta as aberturas.

A rota de cada abertura: OK no perfil e 8 s de espera; uma seta à direita e uma à esquerda na primeira fileira (Continuar assistindo); para baixo até Para você; oito toques à direita e oito à esquerda; quatro rajadas de três toques a 150 ms um do outro (direita, direita, esquerda, esquerda); baixo, cima, baixo e cima; segurar a direita por 1,5 s; OK e voltar; segurar a esquerda por 0,8 s. Cada toque dura 45 ms, como o aperto mediano de um controle no #4350. A tecla segurada repete aos 500 ms e depois a cada 50 ms, como a repetição do Android. Entre uma tentativa e a próxima há 1,5 s e uma leitura de `dumpsys SurfaceFlinger --latency`, que leva 1,3 s.

A gravação mostra títulos e a Casa de uma Pessoa real. Ela fica só neste PC, fora do repositório.

## Como os relógios se encontram

- **A tecla.** O apertador manda KeyEvents pelo `InputManager`, o mesmo caminho do `input keyevent`, e anota o relógio monotônico de cada uma. O `agent-device` só manda toques de duração indefinida, sem repetição e sem hora, por isso o apertador usa o adb.
- **O quadro.** O overlay do `screenrecord` escreve em cada quadro a hora do relógio de parede, ao milissegundo. `readOverlay` lê os dígitos, e a mediana da diferença entre o overlay e o tempo do vídeo põe cada quadro no relógio monotônico. Em cada abertura, nenhum overlay ficou a mais de 0,6 ms da mediana.
- **A apresentação.** O SurfaceFlinger compõe a tela virtual do gravador na mesma passada da tela de verdade. Cada quadro gravado leva a apresentação da camada do app que ele mostra: a mais cedo que veio no máximo 5 ms antes da composição do quadro e no máximo 17 ms depois. Na primeira coleta, os 34 quadros de dois toques tiveram par, entre 3,5 ms antes e 13,6 ms depois.

**O gravador perde quadros.** Das 3.651 apresentações do app no primeiro 1,2 s das tentativas, 860 (24%) não viraram quadro gravado. O primeiro quadro certo pode ter sido um desses. Por isso o relatório dá também o limite de baixo: a primeira apresentação depois do quadro gravado anterior. A mediana desse limite foi de 234 ms, contra 246 ms do quadro gravado. A meta de 100 ms continua longe nos dois.

**A gravação custa.** Nas duas aberturas sem vídeo, a primeira apresentação do app depois da seta saiu em 52,8 ms na mediana (36 toques), e 88,9% dela em até 100 ms. Com o vídeo, foram 68,8 ms e 69,4% (108 toques). A gravação atrasa a resposta em torno de 16 ms na mediana. Os números com vídeo são, então, um teto um pouco pessimista. A primeira apresentação é só um proxy: ela não diz o que o quadro mostra.

**O controle de verdade ficou de fora.** A injeção entra no despacho de teclas do Android. Ela não passa pelo rádio do controle nem pelo driver, cujo atraso esta medida não inclui.

## Linha de base de 27/12 (com o espelho)

Seis aberturas com vídeo e duas sem. Os tempos vão da tecla descer, em ms. O p95 em branco quer dizer que ele cai numa falha.

| Medida                                                       | Amostras | Falhas |     p50 |     p95 |  Máximo | ≤ 100 ms |
| ------------------------------------------------------------ | -------: | -----: | ------: | ------: | ------: | -------: |
| Primeira seta depois de abrir, até o foco apresentado        |        6 |      0 |   299,8 |   404,3 |   404,3 |       0% |
| Toques à direita, até o foco apresentado                     |       48 |      4 |   279,1 |       — |       — |       0% |
| Toques à esquerda, até o foco apresentado                    |       54 |      0 |   217,9 | 1.002,5 | 2.316,2 |       0% |
| Todas as setas simples, primeira incluída                    |      108 |      4 |   246,0 | 1.871,0 |       — |       0% |
| Limite de baixo das setas simples (quadros não gravados)     |      108 |      4 |   234,3 | 1.871,0 |       — |     2,8% |
| Setas simples, até a imagem pronta                           |      108 |      4 |   570,4 | 2.104,8 |       — |       0% |
| Toques em rajada (150 ms), até o foco apresentado            |       72 |     24 |   310,0 |       — |       — |     1,4% |
| Para cima e para baixo, até o foco apresentado               |       30 |      0 |   434,9 | 1.175,6 | 1.302,4 |       0% |
| Seta segurada, da última repetição até assentar com a imagem |       12 |      0 |   592,3 | 1.061,7 | 1.061,7 |    16,7% |
| Seta segurada, da soltura até assentar com a imagem          |       12 |      0 |   587,9 | 1.058,8 | 1.058,8 |    16,7% |
| Abertura, do OK no perfil até o Início assentar              |        6 |      0 | 2.639,3 | 3.252,7 | 3.252,7 |       0% |

**A primeira seta.** Por abertura, a primeira e a segunda seta levaram 257 e 2.316 ms, 404 e 195, 386 e 203, 310 e 187, 243 e 1.871, 300 e 176. A primeira nunca passou de meio segundo. A segunda, uns 2 s depois, travou em duas aberturas. Nessa trava a tela fica parada por 1,4 s, o anel some e o título chega quase 1 s depois. Duas das falhas à direita foram iguais, na quinta tentativa, uns 20 s depois de abrir: nada mudou na tela em 1,8 s. Numa terceira, o anel foi ao vizinho depois de 700 ms e o título só chegou ao lugar fixo depois da seta seguinte. A quarta também não teve, na janela, nenhum quadro com o anel no título certo. As quatro vieram entre a quarta e a sexta seta, no primeiro meio minuto do Início. A causa fica para o #4408.

**Rajadas.** Nas 24 rajadas, o foco terminou no título que os toques simples deixaram no mesmo lugar: cada toque contou uma vez. Mas o primeiro e o segundo toque de uma rajada muitas vezes nunca tiveram o anel no lugar fixo. O anel já estava no pôster seguinte quando o cartão do título pulado chegava. Pela regra do #4406 isso é falha, e o relatório conta assim.

**Seta segurada.** A primeira mudança veio em 48,9 ms na mediana. O cartão final, com a imagem, assentou 592 ms depois da última repetição. A meta anterior era de 350 ms.

**OK.** Nas seis aberturas, OK abriu a página do título em foco ("A Grande Aposta"), e Voltar devolveu o foco a ele. A conferência foi pelos quadros, a olho.

## O que fica aberto

- Nenhuma meta de resposta foi atingida: 100 ms em 95% das setas fica aberta para TV e Início.
- A medida inteira é da camada do app. Ela não mede a luz no painel nem o atraso do controle por rádio.
- O APK medido é uma versão de teste que já estava no Stick, assinada com uma chave que este PC não tem. O pacote de produção, 1140, não estava logado. Um ensaio A/B do #4408 precisa construir a linha de base e a candidata na mesma identidade de teste, e então repetir esta rota nas duas.
- A rota usa conteúdo da Casa real, que muda com o uso: Continuar assistindo e Para você podem trocar de títulos entre um dia e outro.
