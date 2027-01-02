# Operação: banco, store e backups

O que `docs/agents/engine.md` deixa para quem mexe na VPS, no `db:pull`, no store de dados de usuário ou no backup da noite.

O `db:pull` usa o mesmo acesso do `db:publish` (as variáveis `VPS_*`; `set -a; . ./.env.deploy; set +a` antes) e baixa o banco que a VPS serve para `FILMES_BANCO` ou `[paths] database` do `config/local.toml`, com o rsync mandando só o que mudou. Ele recusa quando o schema do banco publicado não é o `SCHEMA_VERSION` deste checkout: rode-o de um checkout do código que está no ar. Se só o WAL remoto tem o novo schema, aguarde o checkpoint antes de baixar o arquivo principal. Um `-wal` com páginas ao lado do banco local também é recusa. A saída não mostra o host nem a chave.

Toda semana o GitHub Actions monta e publica o banco ("Atualização semanal do Catálogo", abaixo). À mão, ele é montado e publicado do PC do Dono, que é Windows. O `db:pull` e o `db:publish` usam o `ssh` e o `rsync` do MSYS2 (`C:/msys64`), e os dois precisam vir do mesmo lugar: no Git Bash, ponha `PATH="/c/msys64/usr/bin:$PATH"` antes do comando. O `VPS_SSH_KEY` é o caminho da chave, não o texto dela.

`FILMES_DATA_STORE=sqlite` guarda os documentos de filmes-dados em `FILMES_USERS_DB` (ou `<banco>-users.sqlite`), não na pasta em git (#465). O padrão do motor continua `git`. As suítes do motor e do MCP rodam inteiras no `sqlite`, o store da produção, e no `git` só os testes do próprio store; `FILMES_TEST_STORES=all` roda as duas inteiras ("Verificar", no `AGENTS.md`). Na VPS, o deploy fixa `FILMES_USERS_DB=/data/users.sqlite` no `app.env`, fora de `db/` (cuja retenção apaga as versões velhas), e as Contas moram lá nos dois stores. A troca da produção para `sqlite` e a volta para `git` são o `frontend/scripts/cutover-wizard.sh` (`--rollback` para voltar), um passo por vez de `vps.ts --store <passo>` (`storePlan` em `deploy-plan.ts`): manutenção, clone em dia, `data:import`, `sqlite`, o export da noite à mão com diff vazio, abrir; a volta é manutenção, `data:export` com commit e push, `git`. Os passos rodam o `ops/data-store.mjs` que o `pnpm build` empacota na imagem (`frontend/vite.ops.config.ts`) num contêiner descartável da imagem no ar, e imprimem contagens e commits, nunca um documento. A operação única do mapa #1151 (#1152: todo Perfil público, todos seguem todos, e uma Conta deixa de cuidar de quem está fora das Casas dela e tem outra Conta) roda do mesmo jeito, por `vps.ts --social profiles|follows|keepers [--account <slug>] [--apply]` (`socialPlan`): sem `--apply` só conta, e com ele grava e troca a imagem no ar por ela mesma, para o recarregar da subida pôr a tabela `follows` em dia. `FILMES_MAINTENANCE=1` faz o store recusar toda gravação com `maintenance` (o app diz `indisponivel`) e deixa as leituras; o `/saude` lê o store, e o `check-live.ts` pergunta a ele.

Depois da troca, o filmes-dados é o export da noite: o `db:publish --build` continua lendo o clone dele no PC do Dono (feito com `git clone -c core.autocrlf=false`; com CRLF, ele recusa), que fica até um dia atrás do `users.sqlite`, e o reload da subida do app (`reloadData`) lê o `users.sqlite` pelo store e preenche essa diferença no banco novo.

Com `FILMES_DATA_STORE=sqlite` e `FILMES_BACKUPS`, o app faz às 04:00 de São Paulo o backup da noite (`packages/engine/src/data/nightly.ts`, #480): uma cópia `VACUUM INTO` do users.sqlite na pasta (as 7 mais novas e, antes delas, a mais nova de 4 semanas, nenhuma com 30 dias ou mais), o export para o clone do filmes-dados num commit sem pai "nightly export <data>", que substitui o da noite anterior, com as mensagens de `changes` desde o último que o remoto recebeu, e o push com lease pela fila de sempre, com o banner do admin quando falha.

Trocar `FILMES_TRAKT_TOKEN_KEY` torna ilegíveis os tokens de todos os Serviços conectados, então cada Pessoa precisa conectar de novo, e muda a assinatura do número da conta que o Finder guarda (`signed`, `frontend/src/platform/connected-service.ts`). Quem conecta de novo a mesma conta parece ter outra (#4743): o que ela tinha desfeito é enviado outra vez, e o registro do Desfazer de antes é apagado. Não há como reconhecer a conta com a chave nova. Troque-a só se ela vazou, e avise antes quem tem o Simkl ou o Kitsu conectado.

A conexão com o MyAnimeList (#4199) só aparece com `FILMES_MAL_CLIENT_ID`, `FILMES_MAL_CLIENT_SECRET` e `FILMES_MAL_ON=on`. As chaves sozinhas não a ligam: ligar é decisão do Dono, depois do sim do MyAnimeList.

O servidor do site confere as variáveis dele ao subir (#3492), pela lista de `frontend/server/variables.server.ts`. Nenhuma é obrigatória. Com uma errada, ele sai antes de atender e diz o nome dela, nunca o valor; o deploy espera a resposta por uns 6 minutos, desiste, mostra essa linha no log e deixa no ar a versão de antes. Conserte a linha no `/opt/filmes/app.env` e publique de novo. As do motor são conferidas por ele, e um erro ali não derruba o servidor.

Os Relatórios de falha (#2924) ficam em `FILMES_REPORTS_DB` (ou `<banco>-reports.sqlite`; na imagem, `/data/reports.sqlite`), sem backup nem export. `FILMES_FAILURE_REPORTS=on` liga o envio, e o deploy a põe no `app.env` (`volumeStep`, #2934); sem ela, `/api/falhas` recusa e o que já chegou continua legível em Operações até expirar. As Falhas em que eles se juntam (#2927) ficam no mesmo arquivo e não expiram.

A velocidade das páginas (#3484) fica em `FILMES_SPEED_DB` (ou `<banco>-speed.sqlite`; na imagem, `/data/speed.sqlite`), também sem backup nem export, por 30 dias e só em contagens por dia. Ela chega por `POST /api/velocidade`, que nem o Nginx nem o log do app anotam; só uma recusa aparece no log do app, pelo status (400, 403, 429 ou 503).

No mesmo arquivo ficam os Inícios da reprodução (#4329), por 30 dias: uma linha por início, na ordem em que acabaram, sem nada que diga de quem, de qual título ou a que horas. O player manda `{ start: … }` pelo `desfecho` que já usa, várias vezes por início, e o servidor recusa qualquer outro campo com 400. O que chegou espera 5 minutos sem novidade e então vira a linha, uma vez por minuto (`frontend/server/playback-starts.ts`). Um início que ninguém terminou de contar, ou um Chromecast de que só uma metade chegou, entra como inconclusivo, a menos que a perda já fosse certa. Reiniciar o servidor ou trocar o contêiner não perde o que já chegou, só o relatório que estava a caminho; o próximo do mesmo início traz tudo de novo.

Uma conta ou um aparelho tem no máximo 30 inícios abertos e manda 120 relatórios por minuto; todos juntos, 1.000 abertos. Passou disso, a resposta é 429, e o player tenta de novo mais tarde sem mexer no filme. Um relatório de mais de 64 KB recebe 400. O fechamento anda em lotes pequenos e atende os outros pedidos entre um e outro, também quando o servidor sobe.

As linhas de código de um relatório (#2929) vêm dos source maps, que entram na imagem pública cifrados. O secret `FILMES_SOURCE_MAPS_KEY` do GitHub (32 ou mais letras, dígitos, `-` ou `_`, por exemplo `openssl rand -hex 32`) serve ao deploy, que o grava no `app.env`. O build roda código que ninguém leu (#2923) e não o recebe: ele fecha os maps com uma chave pública tirada do secret (`frontend/scripts/map-box.ts`), e o job `image`, que não roda nada do build, os abre e cifra. Sem o secret, os relatórios trazem as linhas do arquivo do build. Trocar a chave deixa ilegíveis os maps da semana guardados em `/data/source-maps`. Nunca publique um map aberto nem o anexe a uma execução do CI: o repositório é público. O artefato do build tem só os fechados, por um dia.

O app tem os dele (#2935), cifrados com a mesma chave, em `/opt/filmes/data/updates/maps`. O de cada atualização de JavaScript vai com ela, pelo `app-update.yml`, e fica 30 dias. O do JavaScript que vem dentro de um APK sai da máquina que o compilou, logo depois do `assembleRelease` e antes de outra compilação: `node frontend/scripts/app-map.ts apk`, com `FILMES_SOURCE_MAPS_KEY` e as `VPS_*` do deploy no ambiente. Sem ele, um erro das telas daquele APK traz só as linhas do bundle. O Kotlin não precisa de map.

O `db:publish --build` e o `db:pull` rodam o motor num processo à parte, que recebe só as variáveis de `ENGINE_ENV` (`frontend/scripts/db-build.ts`) e nenhuma chave. Uma variável nova que o motor passe a ler ali entra nessa lista.

## Tamanho do cache das fontes (#5525)

O servidor no ar mantém o `/data/cache.sqlite` abaixo de `[source_cache] max_mb` (`config/weights.toml`, 2048 MiB). A conta é das páginas em uso do arquivo inteiro. Um minuto depois de subir, e de minuto em minuto, ele apaga as respostas do TMDB que venceram e, acima do teto, as que estão há mais dias sem leitura (`packages/engine/src/sources/cache-ledger.ts`). São lotes de até 40 respostas, com 250 ms entre eles. As outras fontes não entram nisso. Só roda com `FILMES_BACKUPS`: o cache do `catalog:update` passa do teto e precisa ficar inteiro.

O arquivo não encolhe sozinho. As páginas apagadas ficam livres nele e recebem as próximas respostas. Para ver quanto está em uso, na VPS:

```sh
python3 - <<'PY'
import sqlite3
db = sqlite3.connect('file:/opt/filmes/data/cache.sqlite?mode=ro', uri=True)
pages, free = (db.execute(f'PRAGMA {name}').fetchone()[0] for name in ('page_count', 'freelist_count'))
print('em uso', (pages - free) * 4096 // 2**20, 'MiB de', pages * 4096 // 2**20)
PY
```

**Para encolher o arquivo**, só com o pedido do Dono e depois que o uso chegar ao teto. A cópia precisa de tanto espaço livre quanto o que está em uso, uns 2 GB, e mais 1 GB de folga. O site fica no ar durante a cópia e para só na troca. Um deploy no meio atrapalha, então confira antes que não há nenhum rodando.

```sh
cd /opt/filmes/data && df -h . && rm -f cache-new.sqlite
nice -n19 ionice -c3 python3 -c "import sqlite3; sqlite3.connect('cache.sqlite').execute(\"VACUUM INTO 'cache-new.sqlite'\")" &&
  python3 -c "import sqlite3; print(sqlite3.connect('cache-new.sqlite').execute('PRAGMA quick_check').fetchone())" &&
  chown 1000:1000 cache-new.sqlite && ls -l cache-new.sqlite
```

Com `('ok',)` na saída, troque:

```sh
docker stop filmes-app
for end in '' -wal -shm; do [ -e "cache.sqlite$end" ] && mv "cache.sqlite$end" "cache-old.sqlite$end"; done
mv cache-new.sqlite cache.sqlite
docker start filmes-app
curl -fsS --retry 60 --retry-delay 5 --retry-all-errors https://finder.temestudo.cloud/saude
```

Com o site respondendo, `rm cache-old.sqlite*` devolve o espaço. Se ele não subir, pare o app, volte os `cache-old.sqlite*` ao nome de antes e suba de novo. O que o app gravou no cache entre a cópia e a troca se perde, e ele pergunta outra vez.

## Dumps privados na VPS (#4077)

`/opt/filmes/catalog`, que só o root lê, guarda o que o runner da atualização semanal não consegue baixar de novo ou não pode expor: os vetores de enredo, os dumps do Wikidata, da Wikipedia e do TMDB, e as respostas do TMDB que a atualização usa, tiradas do cache das fontes. O resto do cache (buscas, Notas previstas, outras fontes) não vai. Nada daqui entra num cache ou artefato do Actions. O acesso é o do `db:publish`:

- `pnpm catalog:store send [--database <versão>]` envia o que o manifesto do config fixa e a VPS não tem, a partir do catálogo desta máquina. Os arquivos ficam como o manifesto do banco `<versão>`: o que está no ar ou, antes de um `db:publish --version <versão>`, o que vai subir.
- `pnpm catalog:store fetch` traz os arquivos do manifesto do config para o catálogo desta máquina, e o cache só quando ela não tem um.

Os dois conferem o SHA-256 dos dois lados e, interrompidos, continuam de onde pararam quando rodam de novo. Com `--dry-run`, leem a VPS, dizem o que fariam e não mudam nada. O `send` recusa quando o disco não guardaria mais um banco do tamanho do maior dos dois que a VPS mantém, com 1 GB de folga.

No fim, o `send` apaga o que não está no manifesto do banco no ar, do anterior nem do que acabou de ir. Se a VPS tem um banco sem manifesto (publicado à mão, sem `send` antes), ele não apaga dump nenhum e diz qual é. Um banco que o deploy migra herda o manifesto do original.

**Para semear a pasta**, no PC do Dono, de um checkout cujo `config/catalog-versions.json` é o do banco no ar:

1. `pnpm catalog:store send --dry-run`, e confira a lista e o banco que ele diz.
2. `pnpm catalog:store send`.
3. `pnpm catalog:store fetch --dry-run` na mesma máquina: `0 files come down` diz que o catálogo local está inteiro. Para provar a volta, rode `fetch` com `FILMES_CATALOGO` e `FILMES_CACHE` apontando para uma pasta vazia.

Até a segunda publicação depois disso, o banco anterior não tem manifesto, e o `send` não apaga dump nenhum.

## Atualização semanal do Catálogo (#4075)

`.github/workflows/weekly-catalog.yml` roda toda segunda às 04:23 de Brasília e publica sozinho. À mão, é um ensaio, que confere e não muda nada, a menos que se peça para publicar, e isso só com o pedido do Dono:

```sh
gh workflow run weekly-catalog.yml                    # ensaio
gh workflow run weekly-catalog.yml -f dry_run=false   # publica
gh workflow disable weekly-catalog.yml                # pausa: nem agenda nem à mão
gh workflow enable weekly-catalog.yml                 # volta
```

A pausa não para uma execução em curso: `gh run cancel <id>`. Só o `master` publica. Antes da primeira, semeie a pasta (acima) com o manifesto do `master`.

A ordem:

1. `build` (`weekly-catalog.ts`), fora da vez do deploy: traz os dumps privados, atualiza os dumps, monta o banco no commit da imagem no ar e confere. Para publicar, envia os arquivos privados com o `catalog:store send` e depois o banco `weekly-<id da execução>`, que ninguém abre ainda.
2. `turn` (`weekly-turn.ts`), fora da vez do deploy: espera, por até 3 horas, não haver deploy rodando nem na fila.
3. `publish` (`weekly-publish.ts`), na vez do deploy: confere que o `master`, o banco no ar e o site estão como o `build` os achou, troca o banco, abre páginas de verdade, apaga os bancos velhos e põe o manifesto no `master`.

Quando o `publish` para:

- **antes da troca, ou o app novo não responde:** o site fica como estava, e o banco enviado é apagado na hora ou na próxima execução;
- **uma página falha depois da troca:** o site volta ao banco anterior;
- **o manifesto não entra no `master`:** o banco novo fica no ar. Rode de novo o job que falhou (`gh run rerun <id> --failed`), que só põe o manifesto: as páginas já abriram uma vez com esse banco (`db-proven`, na VPS), e ele não volta mais ao anterior, mesmo com o site lento. O log tem o manifesto, para o commit à mão;
- **um deploy tomou a vez entre o `turn` e o `publish`:** o Actions cancela o `publish`, nada mudou, e o workflow tenta de novo sozinho (`turn-2` e `publish-2`, depois `turn-3` e `publish-3`). Só depois da terceira vez ele abre a issue; aí, rode de novo do mesmo jeito. O `deploy.yml` fica sem `queue: max` de propósito: com ele, 13 pushes seguidos seriam 13 deploys, e hoje só o mais novo espera.

Uma execução que devia publicar e não publicou abre uma issue com o label `weekly-catalog`, ou comenta na que está aberta, com a etapa, o motivo e o link; a próxima que publicar a fecha (`.github/scripts/weekly-issue.ts`, #4081). Uma execução cancelada conta como falha. Ela diz qual fonte falhou e o tipo da falha (`title.basics.tsv.gz did not come (HTTP 503)`), só com as palavras das listas de `weekly-reasons.ts`: um motivo novo do `update` sai como `another reason` até entrar ali. O ensaio não abre nem fecha nada.

O commit do manifesto sai com o token do job, e por isso não inicia nenhum workflow: nem deploy, nem testes. O próximo push publica como sempre. Como esse commit não tem imagem na VPS, um `db:publish --build` com ele no `HEAD` pede `--sha` com o commit da imagem no ar.

O envio é lento de propósito: no fim de um envio de 590 MB, o site parou por uns 10 segundos. O rsync tem limite de 8 MB/s, e ele e a conferência do SHA-256 na VPS só usam a CPU e o disco que sobram. Isso vale também para o `db:publish`, o `catalog:store` e o `db:pull` à mão (este sem o limite, que é só do envio), porque a VPS é a mesma, de um núcleo.

Uma resposta vazia, ou com menos da metade dos bytes da última, conta como falha da fonte: Wikidata, Wikipedia e TMDB ficam na última cópia, e o IMDb para a atualização. Se a queda for de verdade, a fonte fica na cópia velha toda semana, e o resumo a mostra.

O resumo dá as contagens antes e depois, a data de cada fonte, as que ficaram na última cópia, o tempo de cada etapa e o pico de memória e de disco. O log repete os números de cada conferência e as fontes na última cópia, já que o `gh` não lê o resumo. Uma execução parada fica vermelha e diz o motivo:

- o schema do `master` ou do banco montado não é o do banco no ar: há uma publicação de banco pendente;
- a integridade ou as chaves estrangeiras falham;
- os filmes, as séries ou os Episódios caíram mais que `largestFall`, de `config/catalog-checks.json` (0,005 é 0,5%);
- os vetores de enredo não são os do dump fixado, ou mais que essa parte deles perdeu o filme;
- falta um Filme acrescentado (`catalog additions` no log). Quem lê a lista é o motor, pelo `DataStore`, num contêiner com o filmes-dados e sem rede nem segredo.

O log é público. O motor e a instalação dele rodam em contêineres que não veem a chave da VPS, e do que eles dizem só sai o código do erro ou, da atualização, a fonte e o tipo da falha, porque a mensagem pode citar o filmes-dados. Para ver a mensagem, repita a etapa no PC. O que um script da VPS escreve ao falhar também não sai, só o motivo que `vpsReason` reconhece; o log do app recusado fica na VPS, em `/opt/filmes/logs/app.log`. A conexão é o SSH direto, na porta de sempre: o túnel tem um peer só, e a montagem seguraria os deploys. O secret da porta não entra no workflow, porque o GitHub esconderia os dígitos dele em toda contagem.

## Votação compartilhada (#2232)

Com `FILMES_USERS_DB` definido, rode `pnpm data:voting` na raiz ou `node .output/ops/data-store.mjs voting` na imagem. O DataStore lê as Sessões e imprime um JSON agregado. A janela inclui Hoje (`through`, horário de São Paulo) e os 29 dias anteriores, pela data de início. É uma fotografia do estado atual. Sessões excluídas ou anteriores à instrumentação ficam de fora.

Cada início real no aparelho compartilhado com pelo menos cinco Presentes conta uma vez em `starts`, mesmo sem resposta. Treinar, votação individual, solo e Sessões com Votos independentes ficam fora. `firstPassPercent` é a porcentagem de inícios com ao menos um Match na primeira passagem (`firstPassMatches`, meta ≥ 80%). Sem início, a taxa é nula. `matches` soma filmes unânimes, inclusive em nova passagem. A resposta positiva do último Presente já conta, sujeita a desfazer. Confirmar não altera a taxa.

- `completed` conta escolhas confirmadas. `meanChoiceMs` mede a média até a primeira confirmação, incluindo pausas, ou fica nula sem confirmação.
- `exhausted` conta as pausas sem opções ainda sem escolha. `exhaustionByTurn` guarda a primeira Vez sem opções (a partir de 1), mesmo após nova passagem. Uma retomada com novo baralho após a pausa conta em `explicitRetries` se pedida pelo grupo. Uma tentativa sem filmes mantém a pausa e não conta como nova passagem. Uma volta automática conta em `automaticRepeats` (meta zero).
- As demais ficam em `pending`, inclusive com vários Matches à espera de escolha. Após duas viradas de dia sem atividade na votação passam a `abandoned`. Retomar atualiza a classificação sem criar outro início.

## Etapas da reprodução (#3236)

Para saber quanto cada etapa demora até o primeiro quadro, rode na VPS, no contêiner no ar, `node ops/data-store.mjs playback [<de> [<até>]]`, com dias UTC (`AAAA-MM-DD`), os dois incluídos. Fora da imagem, `pnpm data:playback` com `FILMES_PLAYBACK_STAGES`. A saída é um JSON:

- `plays`: por cliente (`site` ou `app`), aparelho e via, quantas reproduções começaram (`started`), falharam (`failed`) e foram largadas antes do primeiro quadro (`left`).
- `stages`: a mediana (`medianMs`, em passos de 100 ms) e a contagem de cada etapa, com `ended` separando as que começaram (`ok`), falharam (`failed`) e foram largadas (`left`). Leia a mediana de `firstFrame` junto com as largadas: a etapa `left` diz quanto elas esperaram. As do player contam a partir do toque: `list`, `firstPeer`, `firstBytes`, `playerReady` e o fim, um só por reprodução: `firstFrame`, `failed`, `left` ou `awaitingTap`, quando o navegador recusou começar sozinho e a medida acabou com o player pronto. As do servidor são a duração de cada parte: `addon-<nome>`, `lists` (a espera da reprodução pelas listas dos add-ons, nas duas numerações, #6003), `seeds`, `debrid-list`, `debrid-open`, `converter-check` (a espera pela checagem do conversor, perto de zero quando o servidor já sabe, #5921), `direct-links` (os links que os add-ons abrem sozinhos, `failed` quando nenhum serviu), `debrid-beside` (o Real-Debrid pedido ao lado dos torrents, #3245) e o pedido inteiro, `resolver` no começo de uma reprodução e `resolver-next` nos arquivos seguintes. Um add-on que respondeu do cache não conta. Do app vêm também três do filme que já tocava (#3245): `stalled`, quanto ele ficou parado ao todo, uma por reprodução que parou, e `switched`, quanto tempo depois de começar ele trocou de fonte sozinho, uma por troca. `slow` conta, dentro das trocas, as que deixaram uma fonte mais lenta que o filme (#4999), com o tipo da fonte deixada em `route`; o site, que não diz `switched`, conta só `slow` (#5001), e o navegador da TV vem como `site` no aparelho `tv`. Compare a contagem delas com `started`.
- `resumes`: cada retomada automática numa TV (#4962), por modo (`cast` ou `browser`). `first` diz como tinha aberto naquela TV o primeiro arquivo da lista que o pedido podia abrir (`prompt`, `slow`, `failed`, que não abriu, ou `unseen`, sem medida ou entre 4 e 8 s), `reason` por que ele mudou ou ficou, e `opened` como tinha aberto o arquivo que a resposta trouxe (`none`: nenhum abriu). Uma nova contagem na mesma reprodução, depois de um arquivo que falhou ou ao lado de uma conversão, é `next-file`. Enquanto o debrid prepara o arquivo, a TV pergunta de novo a cada 10 s, e só conta a resposta que encerra a espera: se ele nunca ficar pronto, a retomada não entra na contagem. Um pedido que falha no meio dessa espera também não conta. O que ela escolhe à mão também não, nem os arquivos que a TV procura depois numa qualidade escolhida (#4669).
  - Mudou: `prompt-copy`, `unseen-copy` e `slow-copy`, para uma cópia que abriu logo, que ainda não foi medida ou que abriu devagar. A última só ocorre quando o primeiro arquivo não tinha aberto.
  - Ficou por falta de medida: `no-timing`, há uma cópia equivalente e nada mostra que ela abra antes.
  - Ficou por falta de alternativa: `only-file`, `no-equivalent` e `first-unfit` (o próprio primeiro arquivo não se compara com nenhum).
  - Ficou lento porque o servidor já leu as faixas dele e não as da cópia igual: `first=slow` com `reason=tracks-unread` (#4965). Faixas que não dizem nenhum idioma não provam nada: com elas, a cópia continua equivalente.
  - Ficou por ser o melhor: `already-prompt`, ou `slow-copies` e `failed-copies`: a melhor das equivalentes também abriu devagar, ou não abriu.
- `copies`: em quantas retomadas havia ao menos um outro arquivo de cada tipo, entre os que o pedido podia abrir. `prompt`, `unseen`, `slow` e `failed` são equivalentes, pelo tempo de abertura. Os outros não servem no lugar do primeiro: `not-ready`, `not-direct` (a TV não o abre como é), `camera` (só em dados de antes do #4331: a retomada não abre mais uma gravação de cinema sozinha), `unsettled` (o nome e as faixas deixam dúvida), `different` (outra imagem, som, idioma, versão ou origem, como BluRay e WEBRip, ou um tamanho mais de 20% menor que o do outro), `ranked-apart` (igual pelo nome, mas uma regra da ordem ou as faixas o separam) e `tracks-unread`.
- `conversions`: cada arquivo convertido que uma TV começou a abrir (#4758), por modo (`cast` ou `browser`). O tempo vai do primeiro pedido ao conversor até o primeiro trecho de filme pronto para tocar, ou até o fim da espera, e soma as novas tentativas do mesmo arquivo. `upTo` é a faixa, em segundos: 2, 4, 8, 12, 16 ou 20, sempre "acima da anterior e até esta". Não é o tempo até o primeiro byte.
  - `wait`: quantos segundos a página deu àquela conversão, `20` ou, depois de um arquivo que não veio, `8`. Quem desiste no fim do prazo fica na faixa do próprio prazo.
  - `ended`: `answered`, veio filme; `silent`, nada que se pudesse tocar chegou dentro do prazo; `refused`, o conversor respondeu com um erro HTTP dentro do prazo; `failed`, outra falha, como uma resposta vazia; `replaced`, outro arquivo tocou antes; `left`, ela saiu ou escolheu outra coisa antes do prazo. `left` conta a menos: uma TV desligada ou uma página fechada pode não chegar a avisar.
  - `silent` não prova uma conversão lenta: inclui a recusa que viria depois do prazo. Num pedido de 2026-12-28, o conversor só respondeu 503 aos 21,3 s, e a TV, que desiste aos 20 s, contaria `silent`. Por isso `refused` conta menos recusas do que houve.
  - `copy`: `waiting` quando, no fim da espera, a página já conhecia outra cópia que o conversor poderia dar, na mesma voz, pelos idiomas que o arquivo lista; senão `none`. Um idioma só suposto não conta. Ela só procura outra depois de 2 s, então uma conversão que respondeu antes disso é `none`.
  - Numa troca que ela pede no Chromecast (#4669), cada conversão tem `wait=20`, e `copy` diz só o que a página já conhecia: ela não procura outra cópia enquanto tenta uma. Se o minuto da troca acaba no meio de uma conversão, essa não conta: ninguém saiu, e a espera não foi inteira.
  - Um arquivo conta uma vez por reprodução, na primeira espera. Se a página o pede de novo ao conversor, ou se o filme volta depois de uma troca que não deu certo, a conversão já estava em andamento, e o tempo novo não é o dela.
  - Para saber quantas respondem depois dos 8 s, leia só `wait=20`: compare os `answered` de `upTo` 12, 16 e 20 com os que não vieram, em `copy=waiting`. Com `wait=8`, a página desistiu antes de poder saber. Um arquivo cuja conversão o debrid nem descreveu não entra na contagem.

A via `list` é um pedido só da lista. Nas etapas do servidor, `debrid` e `torrent` dizem se a Casa tem Real-Debrid; nas do player, por onde o arquivo chegou, `kept` é o que o aparelho guardou da última vez, e `none`, quando nada foi achado. As contagens ficam 90 dias em `FILMES_PLAYBACK_STAGES` (na imagem, `/data/playback-stages.sqlite`), sem backup. Para comparar uma mudança, use o dia do deploy como corte. Cada pedido também sai no log do contêiner, numa linha `resolver:`.

## Últimos 100 inícios por modo (#4329)

A meta da spec #4323 é que 95 dos últimos 100 inícios conclusivos de cada modo comecem em até 8 s e toquem 10 s sem parar. Para ler onde cada um está, rode na VPS, no contêiner no ar, `node ops/data-store.mjs starts`. Fora da imagem, `pnpm data:starts` com `FILMES_SPEED_DB`. A saída é um JSON só com contagens e medianas:

- `real`: um item por modo (`cast`, `fire-tv`, `android-tv`, `tv-browser`, `phone`, `computer`). Nunca some nem tire a média de dois modos.
  - `conclusive`, `passed` e `missed` contam os últimos 100 conclusivos. `partial` verdadeiro quer dizer que os 30 dias guardados têm menos de 100: `goalMet` fica nulo e ninguém pode dizer que a meta foi cumprida.
  - `unmeasured` são os que não deu para medir desde o mais antigo dos 100, e `passedAtWorst`, quantos dos últimos 100 passariam se cada um deles fosse uma perda. `goalMet` só é verdadeiro com 95 também aí. Com 95 em `passed` e menos em `passedAtWorst`, ele fica nulo: a meta pode ter sido cumprida, e a medição não prova.
  - `cancelled` são as perdas em que a pessoa desistiu de esperar, antes (`before8s`) ou depois (`after8s`) dos 8 s. `otherMisses` são as demais, por motivo. As duas somam `missed`.
  - `inconclusive` são os inícios do mesmo período que não provam nada, por motivo, fora dos 100. `unmeasured` alto quer dizer que o player não consegue medir ou que os relatórios não chegam.
  - `start` é a mediana até o filme começar, só dos que começaram, com quantos foram; `neverStarted` diz quantos ficaram de fora dela. No Chromecast, esse é o tempo mínimo, e `startAtMost`, o máximo. Os tempos vão em passos de 100 ms, para cima.
  - `stages` é a mediana de cada etapa, com quantos a tiveram. Elas se sobrepõem: não some.
- `withoutStarts`: os modos sem nenhum início real em 30 dias. Não é um zero nem um acerto: nada se sabe deles. Um app antigo não manda nada e cai aqui.
- `ownCopy` e `controlled`: Downloads e arquivos da própria pessoa, e os testes controlados. Ficam fora da meta.

Um início entra na conta uns 5 minutos depois do último relatório dele. O som em sincronia não sai daqui: prova-se em testes controlados.

## Comparar grupos de reproduções (#6270)

Operações, em “Diagnóstico da reprodução”, faz as mesmas duas perguntas no navegador: a linha do tempo por código e os totais. As duas telas chamam `playbackReport` e recebem a mesma resposta (#6271).

Na linha do tempo, `missing` com `termination` quer dizer que ninguém contou o fim. `cutOff` verdadeiro diz por quê: o app Android, a aba do site ou a página da TV fechou sem registrá-lo, e ninguém sabe a hora (#6308). Falso, olhe `silent` (#6328). Verdadeiro, o player parou de mandar relatórios há uns 5 minutos ou mais: pode ter sido interrompido, estar suspenso ou estar sem rede. Falso, ele mandou um há pouco. O Chromecast e o navegador de uma TV antiga só chegam a `silent`, e quem fechou de repente e não abriu de novo também.

`node frontend/scripts/site-login.ts cohorts lasting [--mode <modo>] [--version <código>] [--route <rota>] [--opening start|resume|reopen] [--controls]` compara versões, rotas e Aberturas de qualquer máquina com login de administrador. Os valores aceitos estão em `packages/finder/playback-start.ts`, e a versão é o `code` de `app-version.json`. Ao ler a resposta:

- Os `totals` são de `applied`, e não de `asked`. Os filtros em `dropped` foram soltos porque nenhum grupo com eles tinha reproduções bastantes. Um grupo vazio recebe a mesma resposta.
- `mayOmit` vem em toda resposta: pode haver reproduções de `applied` fora dos `totals`, por serem de um grupo pequeno. Ele não diz se há.
- Duas respostas só se comparam nas mesmas `weeks`. As semanas em `withheld` não tinham reproduções bastantes.
- Cada contagem é arredondada para baixo, de 5 em 5, em cada parte somada, e `plays` é a soma delas.
- `totals` nulo quer dizer que nenhuma semana pôde ser contada, e não que houve zero reproduções.
- Uma semana entra 7 dias depois de acabar, e sai inteira quando o primeiro dia dela faz 30 dias: a resposta cobre de 14 a 21 dias. Para uma versão recém-lançada, use a linha do tempo de uma reprodução.
- Um player anterior ao #6270 não manda a versão nem a reabertura: ele conta como início e só aparece sem `--version`.

## Faixas do arquivo (#3314)

O que o servidor aprendeu das faixas de áudio de cada arquivo fica em `FILMES_FILE_TRACKS` (na imagem, `/data/file-tracks.sqlite`), sem backup: apagar o arquivo com o contêiner parado só faz o servidor aprender de novo. Guarda até 50 mil arquivos, e os primeiros aprendidos saem primeiro.

## Tempo das Legendas de cada arquivo (#5463)

O tempo que uma referência forte confirmou para uma Legenda num arquivo, e os tempos das falas do próprio arquivo, ficam na tabela `file_times` do `subtitles.sqlite`, ao lado do `users.sqlite`. Não é dado de usuário: não diz pessoa, Casa, título nem dia. Não tem backup nem prazo, porque um arquivo não muda e, perdido, o tempo se aprende de novo. Guarda 10 mil arquivos (uns 6 KB cada), com até 60 Legendas em cada um; os primeiros aprendidos saem primeiro. Para esquecer um arquivo com tempo errado, apague a linha dele (`file` é `<hash>-<tamanho>`).

## Conferência do arquivo (#3316)

O que a conferência acrescentou às contas de debrid de uma Casa, ou à da Chave do Finder, fica em `FILMES_CHECK_ENTRIES` (na imagem, `/data/check-entries.sqlite`) até ser removido: o número da entrada e um resumo da chave, nunca a chave. Apagar esse arquivo deixa na conta o que uma queda não removeu, porque a próxima conferência só remove o que está nele. Um `track check: entry left` no log é uma entrada que o serviço não removeu; ela sai na próxima conferência por aquela chave.

## SSH do deploy (#2397)

O deploy e o rollback tentam o WireGuard antes do SSH direto. Na VPS, o serviço
`wg-quick@wg-filmes` escuta em UDP 51820. A interface usa `10.203.197.1/32`,
aceita um peer em `10.203.197.2/32` e permite apenas TCP para a porta SSH no
endereço do túnel. As regras de entrada e de encaminhamento acompanham a
interface. O peer é único: dois jobs no túnel ao mesmo tempo derrubam a conexão
do primeiro. Por isso todo job que roda o `deploy-tunnel.sh` espera a vez no
grupo `vps-tunnel`, com `queue: max`, que não cancela quem espera.

No ambiente `production`, o secret `VPS_WIREGUARD` contém, na mesma linha,
a chave privada do runner e a chave pública da VPS separadas por um espaço.
Ao rotacionar, cadastre na VPS a chave pública correspondente ao runner.
Não imprima a configuração nem as chaves. Confira o serviço com
`systemctl is-active wg-quick@wg-filmes` e o transporte no resumo do Actions.
Na ausência do secret ou se a sondagem da porta pelo túnel falhar, o runner
usa o SSH direto. As credenciais SSH continuam obrigatórias nos dois caminhos.

O código 75 de `--publish` indica que o primeiro comando esgotou as tentativas
por timeout antes da autenticação. Só nesse caso o Actions tenta publicar
a mesma imagem uma vez em outro runner. Confira o provedor e a região no
resumo de `runner-report`. O rollback nunca é repetido automaticamente.
O `publish` do `app-update.ts` sai com o mesmo 75, e o `app-update.yml` também
tenta uma vez em outro runner (#2953).

`--publish` termina com o site novo no ar e o contêiner antigo ainda rodando
como `filmes-app-old`. Depois de publicar à mão, rode `node scripts/vps.ts
--finish`, que o aposenta e cuida dos addons. Se um deploy morrer no meio da
troca, publique de novo ou faça o rollback: os dois terminam ou desfazem a
troca pela metade antes de começar (#3429). Não apague `/opt/filmes/switching`.

**Antes de um rollback para uma imagem anterior ao spec #3808.** O
`users.sqlite` não volta com a imagem, e a de antes não conhece os ids
`tmdb-person-…` e `tmdb-company-…`. Ela lê um Veto com um deles como grupo de
tags, e toda Recomendação com aquela Pessoa falha com `invalid_config`. Um filtro
guardado com um deles falha com `invalid_usage`. Então:

1. Ache os documentos que os têm, só lendo o `users.sqlite` da VPS:
   `SELECT path FROM documents WHERE instr(CAST(body AS TEXT), 'tmdb-person-') OR instr(CAST(body AS TEXT), 'tmdb-company-')`.
   O caminho diz de quem é: não o copie para um log, uma issue ou um PR.
2. Sem nenhum em `people/` nem num filtro guardado, faça o rollback.
3. Senão, com o site novo ainda no ar, anote fora do repositório cada Veto e
   filtro com esses ids e remova-os pelo app ou pelo MCP. Só então faça o
   rollback. Não edite o `users.sqlite` à mão.
4. Quando a versão nova voltar, refaça-os com os mesmos ids.

Do #3808 em diante, um Veto com um alvo que a versão não conhece não tira
nenhum filme, e a Recomendação sai com um aviso. Um filtro guardado com um id
desconhecido continua a falhar.

## Diagnóstico da reprodução (#2432)

No depurador da web, leia `player.diagnostics()` no componente do player.
No celular e na TV Android, leia `diagnostics()` em `ViewingActivity`.
A leitura mostra até 16 eventos dos últimos cinco minutos daquele player,
em memória. Compare a ordem de `start`, `media` (erro, silêncio ou parada),
`replacement` e `retry`. Uma seleção manual pode aparecer como `selection`.
A duração em ms mede o pedido até a leitura da resposta. Status zero indica
que não há status HTTP disponível. Não exporte HAR, corpos, exceções, URLs,
identificadores, dados de reprodução ou credenciais.

Na web, `diagnostics()` mostra só esses eventos. O Relatório de falha leva
também até 24 passos do player (`source`, `link`, `cache`, `conversion`,
`track`, `seek`, `recovery`, `link_test`), que `playbackTrace` guarda numa
lista à parte (#2926).

Nas falhas de chamada ao Real-Debrid, o resolver pode devolver o cabeçalho
`Finder-Resolver`. O campo `origin` guarda só a operação (`add`, `info`,
`select` ou `link`) e a categoria (`rejected` para HTTP sem sucesso,
`timeout`, `transport`, `malformed` ou `local`). A ausência do cabeçalho
é inconclusiva, inclusive com servidores antigos. Um 502 sem JSON legível
pode virar `gateway_error` em ambos os clientes.

Para conferir a rota pública, use curl com `-q` como primeiro argumento,
sem cookies, autenticação, parâmetros ou redirecionamentos. Em
`/api/tv/resolver`, GET deve dar 405 (`method`) e POST JSON com `{}`
deve dar 401 (`unauthorized`). Compare apenas status, formato e a categoria
esperada. Esses controles verificam recusas anteriores ao provedor.
Para verificar um 502, use uma origem de teste isolada com a mesma configuração
de proxy, a fixture e o provedor simulado de `finder-playback.test.ts`.
Compare a saída direta e a atravessada pelo proxy com o diagnóstico dos
dois players, primeiro com JSON estruturado e depois com HTML sintético.
Só atribua a perda a uma camada se a mesma resposta controlada mudar ao
atravessá-la. Não provoque falhas em contas reais nem exponha uma rota de teste.

## Atualizações do app (#2757)

O app do Finder pergunta ao site em `/app/atualizacao` se há atualização para a versão de runtime dele (a impressão digital do código nativo, `runtimeVersion: fingerprint`), no protocolo Expo Updates v1 (`frontend/src/platform/app-updates.ts`). O site lê `FILMES_UPDATES` (`/data/updates` na VPS): `<runtime>/<id>/update.json` com o bundle e os assets, e `<runtime>/current` com o id servido. Sem atualização para aquele runtime, ou sem a chave, a resposta é 204. Os arquivos saem de `/app/atualizacao/arquivos/<runtime>/<id>/…`, só os que o `update.json` lista.

O app entra sozinho no que baixou (#3328, `packages/finder/update-restart.ts`): na primeira abertura de um APK, antes das páginas e por até 10 segundos, e na volta ao app quando nada se perde. Ele guarda no próprio `expo-updates` o código do último APK que abriu (`finder-apk`) e a última atualização pela qual reiniciou (`finder-tried`), para nunca reiniciar em círculo; os dois vão ao site no cabeçalho `expo-extra-params`, que o site não lê. Quem abre um APK novo aplica a regra é o JavaScript que veio dentro dele: um APK feito antes do #3328 mostra o JavaScript antigo na primeira abertura.

Tudo o que o app recebe é assinado (`rsa-v1_5-sha256`, `keyid` `main`) com a chave de `FILMES_UPDATES_KEY` (`/data/updates.key`, modo 600, dono o usuário do contêiner). O app carrega o certificado em `packages/finder/certs/updates.pem` e recusa o que não estiver assinado por ela; sem o certificado, o app não aceita atualização nenhuma. A chave privada existe só no secret `FILMES_UPDATES_KEY` do GitHub e na VPS: nunca a imprima, nunca a commite, nunca a copie para um log ou comentário. Quem cria o par, grava o secret, põe o certificado no app e dispara o deploy que instala a chave é o Dono, uma vez, com `frontend/scripts/updates-wizard.sh`. O deploy escreve a chave a partir do secret pelo stdin do ssh e a mantém quando o secret está vazio. Trocar a chave faz os APKs instalados recusarem toda atualização até um APK novo, com o certificado novo, substituí-los.

Quando o Deploy de um push no `master` termina bem, `.github/workflows/app-update.yml` roda no mesmo commit: `expo export`, `frontend/scripts/app-update.ts prepare` (cada preparo ganha id e data novos, e `content` guarda o hash do JavaScript e dos assets) e `publish`, que envia pelo mesmo SSH do deploy só quando o `content` servido pela VPS é outro, troca o `current` e guarda a atualização anterior. Um push que reverte o JavaScript sai como atualização nova, e por isso chega aos aparelhos que pegaram a ruim (#2867). Um deploy que falhou ou que rodou à mão não publica; `gh workflow run app-update.yml --ref master` publica o `master` atual sem esperar deploy. Sem o secret `FILMES_UPDATES_KEY` ou os `VPS_*`, o workflow termina verde com um aviso. Uma mudança nativa gera outra versão de runtime (tudo o que o APK compila ou carrega entra nela, e testes, scripts do `package.json` e o número da versão ficam fora, em `packages/finder/fingerprint.config.cjs`: um arquivo novo que o Gradle ou um config plugin leia de fora do módulo entra ali): a atualização só chega aos APKs feitos daquele código nativo, e o app pede um APK novo pelo canal.

Para voltar um runtime ao bundle que veio no APK, grave a data em `/opt/filmes/data/updates/<runtime>/rollback` (`date -u +%FT%TZ > …`, dono `1000:1000`): o site passa a mandar a diretiva `rollBackToEmbedded`, assinada. A próxima publicação para aquele runtime apaga o arquivo.

Cada publicação apaga também as pastas dos runtimes que ninguém usa (`frontend/scripts/old-updates.ts`, #5526). Uma pasta fica enquanto um APK em `/opt/filmes/android` tem aquele runtime, enquanto tem `rollback`, por 14 dias depois da última atualização dela e enquanto o access log mostra um download dela. Se não dá para ler os canais, os APKs ou o log, nada é apagado, e o log do workflow diz `nothing deleted` e o motivo. Um app de um runtime apagado recebe 204 e continua com o JavaScript que tem.
