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
