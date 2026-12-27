# Onde um arquivo mora

Leia antes de criar um arquivo ou uma pasta, e para achar onde uma área mora. Uma pasta nova ganha uma linha aqui e em `frontend/lint/folders.ts`.

```
packages/engine/           o motor, com Effect v4 (ADR 0003); sem nada de tela nem de HTTP
  src/runtime/             Environment, Today, Run, EngineError e makeEngine (a borda que o app e o MCP chamam)
  src/sqlite/              o serviço Sqlite (leitura, escrita com BEGIN IMMEDIATE) e as funções SQL
  src/rebuild/             `rebuild`: schema/NN_area.sql, steps/<domínio>.ts (listados em steps/index.ts) e schema/compact/ (antes da carga do Catálogo real e depois das etapas com CSV)
  src/recommendation/      Candidatos, utilidade, ordem; signals/<domínio>.ts, constraints/<domínio>.ts, panel/<domínio>.ts
  src/evidence/            Evidência, régua de Força (ruler.ts), redação (wording.ts)
  src/compat/              formatação, datas e valores tipados que preservam o fato_id e a ordem
  src/notifications/       Avisos: kinds/<tipo>.ts (o que vence hoje), listados em kinds/index.ts, e quem já recebeu (notified.ts)
  src/speed/               a Velocidade das páginas: os quatro fatos que o site manda e as contagens de 30 dias, em banco próprio (ADR 0010)
  src/failures/            Relatórios de falha: os campos que se guardam (fields.ts), as Falhas em que os iguais se juntam (join.ts) e o banco próprio deles, de 30 dias (store.ts, ADR 0010)
  src/reading/             Leitura do pedido: a frase do Dono nos campos do pedido; readers/<domínio>.ts, vocabulário em config/request_reading.toml
  src/data/                o `DataStore`, a costura de todo dado de usuário (a pasta filmes-dados ou `users.sqlite`, ADR 0010), e as migrações de `users.sqlite` em users-schema/
  src/stats/               Estatísticas: o período dá o conjunto de filmes (film-set.ts), seções em sections/<domínio>.ts, listada em sections/index.ts; group/ dá as do grupo (#612)
  src/<área>/              o resto: people, episodes (o histórico de Episódios vistos e o Progresso), households, sessions, billboard, catalog, sources, imports, export, evaluation, verify, consult, social (o Perfil e a regra de Visibilidade)
  test/                    Vitest pela costura de test/fixture.ts; o global-setup monta a fixture com o `rebuild` do motor
packages/finder/           cliente compartilhado do Finder, adaptadores Web e React Native TV e o aplicativo Android em Expo (ADR 0019)
  app.config.ts            o app Expo: o `expo prebuild` gera android/, fora do git e nunca editado à mão; app/ tem as rotas do Expo Router e ui/, as primitivas do React Native Reusables (ADR 0016)
  modules/finder-device/   o código nativo como módulo local do Expo: Kotlin, recursos, testes do Robolectric e o motor de torrent (engine/)
  plugins/                 os config plugins do que um módulo não diz (manifesto do app, Gradle, assinatura em finder-app.gradle)
packages/pc-service/       o Motor do filmes (#1938): o motor de torrent do app no PC, em Go, atrás de um portão que só aceita a origem do site no loopback; instala no login no Windows (MSI) e no Linux, e .github/workflows/pc-service.yml publica os instaladores na tag motor-v*
packages/extension/        a Extensão do Finder (#3116): deixa a página do site ler os links do Real-Debrid no navegador do computador; `pnpm extension:build` escreve o ZIP da Chrome Web Store, e store/listing.md diz como publicar
packages/mcp-server/       o servidor MCP sobre o motor, sem transporte: createMcpServer({ engine, owner }), instructions.ts e tools/<domínio>.ts, listados em tools/index.ts
frontend/                  app TanStack Start: MCP por HTTP, OAuth, app web e o Cartaz
  scripts/                 deploy na VPS (deploy-plan.ts, vps.ts, db-publish.ts, db-pull.ts, anon-copy.ts com anonymize.ts, db-build.ts, db-rebuild.ts, db-path.ts, data-store.ts, catalog-update.ts, catalog-store.ts com o catalog-store-plan.ts (os dumps privados na VPS, #4077), weekly-catalog.ts com o catalog-checks.ts (a atualização semanal no Actions e o que ela confere, #4079), weekly-turn.ts (a espera pelos deploys), weekly-publish.ts (a troca do banco dela e o manifesto no `master`, #4080), weekly-run.ts (o que os jobs dela têm em comum), weekly-reasons.ts (o que se diz de uma fonte que falhou) e weekly-catalog-plan.ts (o que rodam na VPS), catalog-additions.ts (os Filmes acrescentados do filmes-dados, pelo motor), catalog-manifest.ts (o manifesto dos dumps, sem o motor), database-file.ts (a conferência do arquivo antes de um envio), model-tags.ts com a rubrica model-tags-rubric.md, embeddings.ts com o run.py da GPU em embeddings/, tag-labels.ts com a tag-labels-rubric.md, check-live.ts, prepare-vps.sh, deploy-wizard.sh, cutover-wizard.sh, cloudflare-wizard.sh, finder-wizard.sh (a mudança para o finder.temestudo.cloud, #1807), cloudflare-email-wizard.sh (o privacidade@ pelo Email Routing, #2592), updates-wizard.sh (a chave das atualizações do app, #2757), app-update.ts (o CI publica o JavaScript do app na VPS), app-map.ts e map-box.ts (o source map do app, e como os maps passam fechados do build para o job com a chave) e cloudflare.ts, a zona do Cloudflare; ADR 0006), o login do MCP para o Claude Code (mcp-token.ts), o de um agente no site para um teste (site-login.ts), a CLI do shadcn (shadcn.ts) o tempo de cada etapa de abrir uma Sessão, em dados inventados (opening-times.ts, #4541), se duas versões abrem as mesmas (opening-parity.ts) e quanto a página demora (opening-browser.ts), os três sobre o opening-data.ts e o opening-network.ts (#4544), as Falhas neste PC (failures.ts), a rotina que as corrige (routine/) e o lançamento do APK (finder-release.ts)
  lint/                    plugins locais do Oxlint, um por arquivo e com teste (rule-config.test.ts confere que cada um está ligado), folders.ts, que confere esta árvore no `pnpm check`, stories.ts: primitiva de src/ui/ds/ sem história falha, e compiler-skips.ts: função do site ou do app que o React Compiler passa a pular falha, e a que ele volta a compilar sai do compiler-skips.json (#3476)
  nginx/                   vhost, TLS, os IPs do Cloudflare (cloudflare-ips.conf), formato de log sem query e rotação que o deploy instala na VPS
  server/addons/           os add-ons do Stremio que a resolução de fontes do Finder pergunta, um arquivo cada (stremio.ts dá o protocolo), listados em index.ts; server/sources.ts junta as respostas por infoHash, guarda por título e as ordena
  server/debrid-client.ts  o que todo Serviço de debrid faz e como falha (`DebridClient`, ADR 0020); um cliente por serviço (real-debrid-client.ts), listados em debrid-clients.ts, e só ele fala com o serviço; debrid-playback.ts ordena e abre, sem saber qual é
  Dockerfile               a imagem: só o .output do build
  .storybook/              o Storybook: histórias das primitivas de src/ui/ds/ (ADR 0008)
  src/ui/tv-page/          o script e o CSS da Página da TV (#4024), que rodam no Chromium 68: sem React nem Tailwind, com build próprio (vite.tv.config.ts); a lógica do receptor é packages/finder/receiver.ts; cast.ts é a mesma página no Chromecast (#4029)
  src/ui/ds/               o sistema de design ("Sala de cinema", DESIGN.md, ADR 0013), sobre as primitivas de src/ui/shadcn/
  src/routes/cartao/       os cartões das prévias de link (ADR 0015): uma rota por cartão, que lê o que a página lê como visitante e desenha a peça `<tipo>-link-card.tsx` de src/ui/ds/ com o `cardResponse` de src/platform/card-image.ts; a página põe o `linkPreview` de src/ui/link-preview.ts no `head`
config/                    pesos e vocabulários fixos (*.toml), o manifesto dos dumps (catalog-versions.json), a queda que a atualização semanal aceita (catalog-checks.json), as Tags do modelo (model-tags.jsonl, ADR 0009), os pares de IDs da mesma obra (other_releases.toml, #3377) e o que não é tema nos Parecidos (theme_rows.toml, #3842), com as chaves em inglês (ADR 0002), lidos como estão
tests/fixture/             a fixture do motor: catalogo/, config/ (o que vai por cima do config/ do repositório), dados/ (people/, com as chaves em inglês), gravacoes/, letterboxd/, trakt/
scripts/                   gancho de push (verify-push.ts, install-hooks.ts), plano do CI (affected.ts, plan-run.ts, test-parts.ts, ci-record.ts, compare-with.ts) e o que toda execução local de teste usa (local-workers.ts, end-with-runner.ts); static-check.ts e type-check.ts são o `vp check` e o `tsc` que esperam a vez, como o e2e (machine-turn.ts); lane.ts entrega os worktrees permanentes
```

Os módulos (etapas de carga, sinais, Restrições, leitores, seções de Estatísticas, ferramentas MCP e réguas do Painel) ficam agrupados por domínio e listados no `index.ts` da pasta. Preserve a ordem de execução ao incluir um item.
