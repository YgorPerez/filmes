# Finder no celular · Os fluxos com login ([#4418](https://github.com/YgorPerez/filmes/issues/4418))

Esta é a linha de base dos fluxos do Finder no Redmi Note 11 Pro, sem nenhuma mudança no app. O relógio, a gravação e o custo dela são os do [#4425](2026-12-27-phone-launch-first-command.md). Aqui estão a rota e a resposta certa de cada fluxo, definidas antes de medir.

## A resposta certa de cada fluxo

O tempo vai do dedo descer, ou da tecla, até o primeiro quadro em que a região da resposta está como no fim da tentativa. Numa sequência rápida, conta a partir do último toque e só vale o quadro em que ela para. Num arrasto, e onde o filme continua andando, vale a primeira mudança da região. Uma região que termina como começou conta como falha.

| Fluxo                  | Rota                         | Resposta certa                                                            | Prontidão, à parte          |
| ---------------------- | ---------------------------- | ------------------------------------------------------------------------- | --------------------------- |
| Abertura (#4425)       | `record`, com login          | A aba tocada acesa na barra                                               | A tela inteira parada       |
| Início (#4427)         | `shelves`                    | A fileira ou a página segue o dedo; o título tocado abre; Voltar o mostra | Página e pôsteres parados   |
| Menu (#4430)           | `menu`                       | A aba tocada acesa; numa troca no meio do caminho, a última               | A página da aba parada      |
| Busca (#4433)          | `search`                     | O campo mostra o texto digitado                                           | Os resultados parados       |
| Título (#4436)         | `title-film`, `title-series` | O alto da página do título; a parte da aba tocada                         | A página parada             |
| Listas (#4439)         | `lists`                      | A lista segue o dedo; Voltar chega ao mesmo lugar                         | A lista parada              |
| Ajustes (#4442)        | `settings`                   | O interruptor no valor novo                                               | O valor ao reabrir a página |
| Player (#4445)         | `player`                     | O ícone de pausar ou reproduzir, os controles, a barra na posição nova    | O quadro do filme parado    |
| Perfil e Conta (#4448) | `account`                    | O alto da página aberta                                                   | A página parada             |
| Sessões (#4451)        | `sessions`                   | A aba acesa; a Sessão tocada aberta                                       | A página parada             |

A Conta usada é de verdade. Por isso nenhuma rota vota, cria ou apaga uma Sessão, nem entra no perfil de outra pessoa. O interruptor de Ajustes muda um número par de vezes e termina como estava.

## Como reproduzir

O login, a build e a preparação do aparelho são os do #4425. Os vídeos mostram títulos de uma Conta real e ficam só na máquina, fora do repositório.

1. `node packages/finder/phone-latency-run.ts screen-rehearse <fluxo> <ensaio> --package <pacote>` anda a rota uma vez, devagar, e guarda só o lugar de cada alvo, achado pelo `uiautomator`.
2. `screen-record <fluxo> <pasta> <ensaio> --package <pacote>` repete a rota nesses lugares, grava a tela e lê os quadros, o `gfxinfo` e a CPU de cada thread. `--no-video` mede sem gravar, e `--reduced-motion` desliga a animação durante a rota e devolve o valor depois.
3. `screen-analyze <pasta>` julga cada tentativa e monta `stills-*.png`: antes, na resposta e no fim. Confira nelas se o alvo era o certo.
4. `screen-report <pasta>...` junta as repetições.

As letras entram como teclas pelo despacho de entrada do Android. A medida não inclui o teclado da tela nem o atraso da tela sensível ao toque.

## Aparelho e condições

Valem para todos os fluxos deste documento.

- **Aparelho:** Redmi Note 11 Pro, LineageOS 16 (`lineage_viva-userdebug 16 BP2A.250605.031.A2`), 1080 × 2400 a 440 dpi, tela a 120 Hz, navegação por gestos, escala de animação padrão.
- **Build:** `cloud.temestudo.finder.debug` 1144 (`1.2.0-beta.61`), compilada em release do `80da217ad`, com a chave de debug e sem o motor de torrent. O código do app é o da ponta do spec em 28/12/2026. SHA-256 do APK: `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`.
- **Cache:** cada rodada começa com o app parado e com o cache de imagens e de dados que as rodadas anteriores deixaram.
- **Rede:** Wi-Fi a 433 Mbps (RSSI perto de −43 dBm), com o Tailscale ligado do começo ao fim. O servidor é o de produção.
- **Energia e calor:** carregando pelo USB, bateria a 34 °C, sem limite térmico (estado 0).

O espelhamento de tela do T3 ficou desligado em todas as rodadas. Cada fluxo tem rodadas com vídeo, que dão os tempos, e uma sem vídeo, que mostra se gravar atrasa o app.

**O custo dos quadros é uma aproximação.** Ele vem do `gfxinfo` e vai do começo do quadro na thread de interface até o fim no RenderThread. Inclui esperas e deixa de fora o JavaScript antes do quadro e o tempo próprio da GPU. As metas são 6,06 ms de média (165 FPS) e 16,67 ms na média do 1% mais lento (60 FPS). "Dentro" ou "fora" diz só o que essa aproximação mostra.

## Menu e transições (#4430)

**Nenhuma troca de aba respondeu em até 100 ms.** Tocar numa aba a acende em 269 ms na mediana. Voltar ao Início leva 150 ms. O último destino venceu nas 15 trocas pedidas no meio do caminho, e nenhum comando se perdeu.

| Ação                             | Amostras | p50 | p95 | Pior | Até 100 ms | Falhas | Página pronta, p50 / p95 | Maior parada, p50 / pior |
| -------------------------------- | -------: | --: | --: | ---: | ---------: | -----: | -----------------------: | -----------------------: |
| Primeiro comando de cada rodada  |        3 | 666 | 685 |  685 |       0,0% |      0 |                        — |                        — |
| Tocar uma aba                    |       60 | 269 | 407 |  685 |       0,0% |      0 |                289 / 996 |                200 / 466 |
| Trocar de aba no meio do caminho |       15 | 233 | 308 |  308 |       0,0% |      0 |                213 / 292 |                112 / 167 |
| Voltar ao Início                 |        9 | 150 | 185 |  185 |       0,0% |      0 |                150 / 185 |                150 / 185 |

| Quadros (aproximação)            | Quadros | Média | Média do 1% mais lento | Meta de 6,06 ms | Meta de 16,67 ms |
| -------------------------------- | ------: | ----: | ---------------------: | --------------- | ---------------- |
| Tocar uma aba                    |    2783 |  18,2 |                  160,3 | fora            | fora             |
| Trocar de aba no meio do caminho |     749 |  16,6 |                  106,6 | fora            | fora             |
| Voltar ao Início                 |     372 |  18,9 |                   96,6 | fora            | fora             |
| Todas                            |    3904 |  17,9 |                  146,7 | fora            | fora             |

Do toque ao primeiro quadro que o app apresenta: 46 ms (p50) e 150 ms (p95) gravando, 45 e 143 ms sem gravar.
CPU do JS por ação, p50: Tocar uma aba 159 ms, Trocar de aba no meio do caminho 279 ms, Voltar ao Início 249 ms.

Foram três rodadas com vídeo, uma sem e uma com a animação reduzida.

- **O primeiro toque em Explorar é o pior:** de 583 a 685 ms, contra 260 a 326 ms nas visitas seguintes.
- **A primeira visita a Amigos demora a ficar pronta:** a aba acende em cerca de 200 ms, mas os dados só chegam entre 1,8 e 2,0 s. Em Sessões, entre 0,8 e 1,0 s. Nas visitas seguintes, a página fica pronta quase junto com a aba.
- **Animação reduzida não muda a resposta:** 269 ms na mediana de 20 toques e 153 ms em Voltar.
- **O JavaScript ocupa boa parte da espera:** cerca de 160 ms de CPU por toque na mediana e 750 a 825 ms na primeira visita a Amigos.

Explorar estava com os filtros Séries e Anime ligados nessas rodadas.
