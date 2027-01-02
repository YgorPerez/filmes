# Testes e CI

Leia antes de escrever ou mudar um teste, de mexer no CI e quando um check do PR falha. O que rodar na máquina está em "Verificar" do `AGENTS.md`.

## Regras de teste

- **Teto de tempo por arquivo.** Um arquivo de teste fora de `.github/test-ceiling.json` tem 20 s, e um listado tem o tempo dele; todo teto tem 10% de folga, e o verificador roda de novo, sozinhos, só os arquivos acima dele: reprova apenas o que estourar nas duas vezes. Decisão do Dono de 2026-12-09 (#1190, mapa #1189; teto padrão elevado para 20 s em #1780).
- Teste o comportamento, não a fiação. Um teste que precisa de timer ou sleep para passar está errado.
- Uma regra do motor se prova no teste do motor. O teste de `frontend/src/platform/` prova o que a plataforma faz (cookie, cabeçalho, redirect, limite, cache, a recusa de cada erro) e leva um teste por caminho até o motor: a operação certa, com o Dono certo. Decisão do Dono de 2026-12-09 (#1195, mapa #1189).
- Uma supressão nova (`oxlint-disable`, `@ts-expect-error`) leva o motivo no mesmo comentário; sem ele, reprova. Prefira consertar: o código não tem nenhuma. Decisão do Dono de 2026-12-22 (#3000).
- **Um store num PR.** As suítes do motor e do MCP são dois projetos do Vitest, um por `DataStore`. O `sqlite`, o store da produção, roda a suíte inteira. O `git` roda só os testes do próprio store, listados em `GIT_STORE_TESTS` no `packages/engine/vite.config.ts`: a costura do `DataStore`, o store em git, o `data:import` e o `data:export`, o export da noite e o que só o git faz (`test/data/git-folder.test.ts`); no MCP, nenhum. Um teste novo sobre a pasta ou o repositório do filmes-dados vai para um arquivo dessa lista; todo o resto roda só no `sqlite`. `FILMES_TEST_STORES=all pnpm test` roda os dois projetos inteiros, como antes, e é o que a suíte da noite usa. Decisão do Dono de 2026-12-09 (#1191, mapa #1189).
- **Testes só pelas costuras.** Motor: `useFixture()` (`packages/engine/test/fixture.ts`) dá uma cópia da fixture já construída e roda as operações públicas por `makeEngine`, a mesma borda do app e do MCP; nada de importar o interno de uma área. MCP: cliente do SDK sobre `InMemoryTransport`, com o motor de verdade (`packages/mcp-server/test/connect.ts`). Nenhum teste usa rede.
- **Saída do motor.** Verifique o comportamento por `makeEngine` com a fixture, usando exemplos curtos de ordem, Evidência e Força. Ao mexer no cálculo do `fato_id`, confira os IDs conhecidos e a estabilidade entre reconstruções (#1748).
- **Fixture.** `tests/fixture/catalogo/<tabela>.csv` vai direto para a tabela de mesmo nome; coluna `fato_id` ausente é calculada do conteúdo da linha. O `LEIAME.md` da fixture diz quem deu Nota a quê; acrescente filmes com IDs novos em vez de mudar os existentes.

## Execução curta de um PR

Com o motivo do teste escrito no PR (`AGENTS.md`, “Verificar”), consulte a sugestão offline. Troque `origin/master` pela base do PR. Se o defeito só aparece em um modelo, acrescente o nome dele ao fim do comando (`tcl`, `firestick`, `firestick2` ou `redmi`).

```sh
git diff --name-only -z origin/master...HEAD | node scripts/device-suite/pr-plan.ts
```

- Use `runnerArgs` no `pnpm device-suite --print-request` com os APKs de laboratório da base e do ramo e o clipe fixo. Leia `devq help request` antes de enviar. Escolha só um aparelho de `devices`. Para trocar por outro da lista, substitua o valor de `--device`.
- Se `suggested` for falso ou `runnerArgs` vier vazio, a suíte não cobre o caso. Para um bug que só o aparelho mostra, verifique a reprodução específica. Registre no PR o que ficou sem verificar, inclusive os fluxos em `omitted`.
- Sem resultado, tente mais uma vez no mesmo aparelho ou num equivalente. Se o bug só aparece no aparelho, cabe um terceiro pedido. Conte a hora de espera desde o primeiro pedido. Se for só desempenho, o PR já pode entrar com a medida pendente. Corrija qualquer defeito constatado antes do merge.

O orçamento de 10 minutos inclui o preparo. `--minutes` informa a fila e `--max-minutes` evita iniciar outra etapa que o executor estima que não cabe. Confira o tempo do início ao fechamento do pedido. O piloto (#5895) ainda não demonstrou que a execução completa cabe nesse intervalo.

### Tempo das páginas no Redmi (#6351)

Para saber se uma mudança deixa mais rápido abrir uma página do app de celular, ou voltar dela, leia `docs/agents/phone-comparison.md`: quando medir, o plano, o pedido à fila e o veredito.

### Início a frio no Fire Stick 2 (#6234)

Para comparar só o `TotalTime` do Android, use dois APKs de laboratório RingTiming da mesma versão e assinatura, com os mesmos dados inventados no seletor. Leia `devq help request` e substitua o número do ticket e o ID do pedido.

```sh
node scripts/device-suite/short-startup.ts A.apk B.apk filmes#6234 > /tmp/startup.json
devq submit /tmp/startup.json --file A.apk --file B.apk
devq wait 659
devq show 659 --raw | node scripts/device-suite/short-startup.ts --report
```

No pedido 659 (AFTMM), os três pares AB, BA, AB ocuparam 588 s da tomada ao fechamento, incluindo preparo e restauração. A já estava instalado. O guardião copiou dele 45.940.736 bytes comuns para reconstruir B e conferiu os dois APKs. Outra instalação inicial ou menos bytes em comum podem aumentar o tempo. Navegação e reprodução continuam sem prova de que caibam nos 600 s. Um resultado `inconclusive` preserva o tempo disponível e deixa a comparação em aberto. A medida é informativa.

## Contas de verdade

Um teste que escreve numa conta de um serviço conectado (Trakt, Simkl, AniList, MAL, Kitsu) mexe na lista de alguém (#4225):

- Espere a pessoa entrar pelo site; nunca peça a senha nem o token dela.
- Copie as listas antes do primeiro envio, use poucos títulos e desfaça no fim o que o teste fez.
- Pergunte antes de qualquer coisa que remova em massa.
- Listas, nomes, tokens e links temporários de reprodução ficam fora de log, commit, issue e PR. Apague os links depois do teste.

## Histórias e e2e

Uma primitiva nova em `frontend/src/ui/ds/` leva uma história no mesmo PR (`frontend/lint/stories.ts`). A história recebe os dados por props: de `@filmes/engine` e `#/platform/*` ela só importa tipos. O CI roda as histórias no job `stories`.

O e2e do app (Playwright) faz o build, sobe o app com um Google falso (`frontend/e2e/fake-google.ts`) e as Pessoas da fixture; o CI o divide com o `--shard` do Playwright, cada parte com o build dela: dez depois do merge, com os pesos do `pr.yml`, e três à noite. O projeto `mobile` roda só os testes com a tag `@layout` (`test('…', { tag: '@layout' }, …)`): os que dependem do layout do celular (as abas embaixo, uma folha, uma barra presa, o swipe, uma captura a 390). `E2E_ALL_MOBILE=1` roda o celular em todo teste. Um teste sem a tag que grava num dado que os dois projetos dividem continua com o `test.skip` de um projeto só, sempre o `desktop`. Decisão do Dono de 2026-12-09 (#1193, mapa #1189).

O servidor de cada arquivo de e2e sobe com o primeiro teste dele e fica no máximo um por worker (`frontend/e2e/run.ts`); as portas são escolhidas na hora. Fora do CI, o e2e, as histórias e o Vitest tiram o número de workers dos núcleos e da memória livres no começo (`scripts/local-workers.ts`). Nada sobrevive à execução, nem com SIGKILL: um processo que um teste ou um script sobe recebe `--import` do `frontend/e2e/end-with-parent.ts` e um stdin em `pipe`, e a execução cai com o comando que a chamou (`scripts/end-with-runner.ts`). Decisão do Dono de 2026-12-22 (#2886).

## O CI

Precisa de pnpm e Node 24, que roda `.ts` direto, sem build. O CI roda em três momentos:

- **No PR** (`.github/workflows/pr.yml`), para o `master` ou um `spec/*`: só o que o diff afeta, pelo plano de `scripts/affected.ts` e `scripts/plan-run.ts`: o Vitest `--changed` nas pastas que o plano escolhe (tudo, quando o diff mexe no lockfile, num config ou no CI), as histórias, o build com o limite de peso, formato, lint, tipos e o code health contra a base. O site roda em até quatro partes, o motor em até três (`scripts/test-parts.ts` conta os testes que o diff alcança: um diff pequeno fica em uma), as histórias em uma por projeto do navegador, e o React Compiler e o code health em jobs próprios. Decisão do Dono de 2026-12-27 (#4258, #4260). Num PR que já rodou, um push testa só o que mudou desde o que cada suíte testou por último (`scripts/ci-record.ts`): o que falhou roda de novo, a suíte que não terminou continua devendo o que não testou, e o que entrou da base conta como mudança. Os testes que o PR mudou rodam de novo quando muda um arquivo que o grafo de imports não segue. Depois de um rebase, ou sem um registro em que confiar, compara o PR inteiro. O resumo do job `plan` diz com que commit cada suíte foi comparada e por quê; formato, lint, tipos e code health leem sempre o projeto inteiro. Decisão do Dono de 2026-12-27 (#4258, #4261). Os três testes lentos do motor (`SLOW_ENGINE_TESTS`) só rodam quando o diff mexe no que eles provam. Num PR para um `spec/*`, as histórias, o build e o code health ficam para o PR do spec no `master` (#3863). **O PR não roda e2e.** Decisão do Dono de 2026-12-22 (#3001).
- **Depois do merge no `master`** (`.github/workflows/master.yml`): a suíte inteira, com o e2e, em paralelo com o deploy e sem segurá-lo. Um merge novo cancela a execução anterior. Uma falha de verdade abre a issue `master-red` com os PRs suspeitos, e o site fica como está até o conserto. Quem fez o merge acompanha essa execução e conserta o que quebrou. Decisão do Dono de 2026-12-22 (#3001).
- **Toda noite** (`.github/workflows/nightly.yml`): a suíte inteira e completa (`FILMES_TEST_STORES=all`, `E2E_ALL_MOBILE=1` e os três testes lentos do motor) no `master` e em cada `spec/*` ainda não mesclado nele. Uma noite vermelha abre uma issue com o label `nightly`, ou comenta na que está aberta, com o ramo, os jobs que falharam e o link da execução; a primeira noite verde a fecha (`.github/scripts/nightly-issue.ts`). Um ramo que não mudou desde a última noite verde dele fica de fora (`.github/scripts/nightly-branches.ts`). Decisão do Dono de 2026-12-09 (#1192, mapa #1189); a noite sem novidade, de 2026-12-24.

**Não rode a suíte completa à mão antes de um merge, nem peça ao Dono para rodar.** O merge espera só os checks do PR. O `master.yml` roda o e2e depois do merge, e a suíte da noite cobre o dia em que os merges o cancelaram. `gh workflow run nightly.yml --ref <ramo> -f branch=<ramo>` é só para quando o Dono pedir. Decisão do Dono de 2026-12-24.

**O app Android no CI** (`.github/workflows/finder.yml`): os testes em TypeScript rodam em todo PR que mexe no app. O APK (`android`) e os testes em Kotlin (`kotlin`) são dois jobs que começam juntos, cada um com a sua chave do que já ficou verde: o APK, só quando muda o que ele compila ou carrega (a versão de runtime, `packages/finder/fingerprint.config.cjs`); os testes em Kotlin, também quando muda o que eles leem. Num PR para um `spec/*`, o APK fica para o PR do spec no `master`; onde ele não é construído, o job só prova que o JS do app ainda empacota. Os testes em Kotlin rodam várias classes ao mesmo tempo (`packages/finder/kotlin-forks.gradle`), então um teste não conta com estar sozinho na máquina. O `build.gradle` do módulo entra na versão de runtime: não mexa nele por causa do CI. Decisão do Dono de 2026-12-27 (#4258, #4259). Um push num `spec/*` não roda nada disso: o PR do ramo já roda. Decisão do Dono de 2026-12-24. As telas antes e depois só são capturadas num PR com o label `screens` (`screens.yml`, #3863).

**Teste que falha no CI.** Com até 5 falhas, o `.github/scripts/run-tests.ts` roda cada uma de novo sozinha, até 2 vezes. A que passa é instável, e a que também falha na base não é do PR: as duas ganham uma issue própria (`flaky` ou `broken-on-base`, com `urgent` na terceira vez em 7 dias) e não seguram o merge. Um teste instável num arquivo que o PR muda segura: conserte-o no próprio PR. Consertar é achar a causa; aumentar o tempo, pôr um sleep ou pular o teste não conta. O resumo de cada job diz o veredito de cada teste, e o artefato `e2e-failures-*` traz as capturas e os traces. Decisão do Dono de 2026-12-22 (#2999).

**Code health.** O fallow e o React Doctor só reprovam o que o PR piorou em relação à base (`scripts/check-code-health.ts`), e não há exceção: conserte o que piorou. O CI conserta formato e lint e commita no ramo do PR, então puxe o ramo antes do próximo push. Um comentário único no PR diz o que piorou, quanto o código cresceu (só aviso, `scripts/code-size.ts`) e o veredito de cada teste que falhou. Decisão do Dono de 2026-12-22 (#3000).

## Ganchos e comandos

Os ganchos entram com `node scripts/install-hooks.ts`, uma vez por clone. O de commit (`scripts/pre-commit.ts`) conserta formato e lint dos arquivos do commit, sem tipos, e para se um deles também tem mudança fora do commit. O de push confere as supressões e a proteção do `master` e, quando o `.git/config` do clone os define, recusa commits com e-mail de um domínio em `filmes.refusedEmailDomain` e, no `origin`, commits e tags que descendem de um `filmes.refusedRoot`. O script de instalação diz como definir os dois. Os testes ficam no CI.

```sh
pnpm install      # uma vez: o workspace inteiro, e o patch do @effect/tsgo no prepare
pnpm check        # formato e lint (Oxfmt, Oxlint com tipos), tipos, testes, fallow e React Doctor
pnpm check:static # só formato, lint e tipos (`vp check`), um por vez na máquina: use este, nunca `vp check` direto
pnpm typecheck    # só os tipos, também em vez: num pacote, `pnpm --filter <pacote> typecheck`, nunca `tsc` direto
pnpm --filter frontend e2e   # o app no Chrome da máquina
pnpm test:stories # cada história do Storybook no Chrome, no celular e no desktop
pnpm storybook    # o Storybook na porta 6006
pnpm dev          # o app em desenvolvimento, com o TanStack Devtools (o que o Query e o Router guardam) na aba da borda direita; o build o recusa
```

## Sinal de CI para o coordenador (#4370)

Na conferência que já faz do PR, rode `gh auth switch -u YgorPerez && node scripts/ci-signals.ts <número>`. O comando consulta o GitHub uma vez por chamada, sem criar monitor, enviar mensagem ou mesclar. A saída JSON v1 traz o commit em `head`, a próxima ação em `action` e a primeira etapa com falha de cada grupo em `failures`. Abra o job pelo ID e procure o número da etapa. Um ID ou uma etapa ausente aparece como `null`. A consulta recusa mais de 100 checks ou uma troca de commit durante a leitura. Em erro, confira o código em stderr e repita a consulta.

Mostre o lembrete somente quando `remind` vier verdadeiro. Isso ocorre na primeira conferência com merge liberado após dez minutos desde o último check concluído ou a última atualização do PR, o que vier depois. As lanes do mesmo clone dividem um marcador por PR e commit no diretório comum do Git. Clones distintos têm marcadores independentes. Para reproduzir sem rede, use `node scripts/ci-signals.ts --fixture <arquivo.json> <instante-UTC>` com os campos `pull` e `checks` de `scripts/ci-signals.test.ts`. A reprodução usa marcadores separados.
