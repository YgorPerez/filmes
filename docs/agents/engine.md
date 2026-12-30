# Rodar o motor

Leia antes de mudar o schema do banco derivado, de rodar um script de operação (`db:*`, `data:*`, `catalog:update`, `failures`) ou de chamar uma fonte sob demanda.

O motor não tem linha de comando: quem o chama é o app (`pnpm dev`, `pnpm build && pnpm start`), o MCP dentro dele e os scripts de operação, que leem as variáveis `FILMES_*` (`packages/engine/src/runtime/Environment.ts`; `config/local.toml`, fora do git, dá os caminhos de uma máquina).

```sh
pnpm catalog:update                  # baixa e fixa os dumps (FILMES_CATALOGO) no manifesto do config/
pnpm model-tags prepare|merge --out <pasta>  # o lote das Tags do modelo, com subagentes do Claude Code entre os dois passos (ADR 0009)
pnpm embeddings prepare|merge --out <pasta>  # os Vetores do enredo, com o run.py na máquina com a GPU (RTX 3060) entre os dois passos (frontend/scripts/embeddings/README.md, ADR 0009)
pnpm db:publish --build --dry-run    # monta o SQLite com o `rebuild` a partir do filmes-dados e mostra o plano
pnpm db:publish --build              # só monta e publica se faltar banco ou o schema diferir (ADR 0006)
pnpm db:publish --build --force      # reconstrói mesmo com o mesmo schema
pnpm db:publish --build --allow-missing-dumps  # monta sem os dumps do Wikidata que faltam no manifesto
pnpm db:pull [--dry-run]             # baixa o banco publicado na VPS para o caminho do banco desta máquina
pnpm anon:copy [--no-start|--start|--clean]  # o banco e o users.sqlite da VPS anonimizados numa pasta fora do repositório, e o app sobre eles com o Google falso, para os testes de persona (#1005)
pnpm opening:times [--rounds n] [--cases a,b] [--films 0,20000] [--engine <checkout>]...  # os Tempos do Recomendar, etapa por etapa, em dados inventados e sem rede; com dois --engine, compara duas versões em turnos (#4541)
node frontend/scripts/opening-parity.ts --engine <checkout> --engine .   # se duas versões abrem as mesmas Sessões, com e sem a lista preparada; cada diferença sai com o trecho (#4544)
node frontend/scripts/opening-browser.ts --engine <checkout> --engine .   # do Recomendar ao primeiro filme na página de verdade, no celular e no desktop, com o build de cada versão já feito; com --visits, quantas Recomendações uma visita calcula (#4544)
pnpm failures new|list|show|prepare|play|clean|state|summary  # as Falhas do site e do app: ler, repetir neste PC e mudar o estado, com o login do MCP de um admin; o uso e os códigos de saída estão no topo de frontend/scripts/failures.ts
pnpm cloudflare [--apply]            # confere (e com --apply acerta) a zona temestudo.cloud no Cloudflare, com o CLOUDFLARE_API_TOKEN do .env.deploy
pnpm data:import <filmes-dados> <users.sqlite>   # a pasta em git para dentro do users.sqlite (#477)
pnpm data:export <users.sqlite> <pasta>          # e de volta
pnpm data:nightly                    # o backup e o export da noite, uma vez, com as variáveis do app (#483)
pnpm data:social profiles|follows|keepers <slug> [--apply]   # a operação única do mapa #1151 sobre o users.sqlite (#1152); sem --apply, só conta
```

No `catalog:update`, um grupo do Wikidata, as competições da Wikipedia, os rótulos ou um dump do TMDB que não vem fica na última cópia, com a data dela, e a saída o lista em `kept` (`source`, `date`, `reason`) e em `warnings`. Se os rótulos falham e os últimos não cobrem os itens novos, os grupos voltam juntos à última cópia. Uma falha do IMDb ou da GroupLens, ou de um grupo sem cópia no catálogo, derruba a atualização e deixa o manifesto como estava (#4078).

O `db:publish --build` consulta o schema pelo SQLite da imagem no ar, incluindo o WAL. Se o schema já confere, pula a carga e o envio. Com `--dry-run`, monta localmente sem consultar a VPS. Se o `catalog-versions.json` não tem um grupo de dumps do Wikidata que o código carrega (`wikidata-tmdb`, `wikidata-equipe`), ele recusa e diz qual: traga-o com o `catalog:update`. O `--allow-missing-dumps` só serve para publicar sem o que esse grupo dá. O `db:pull`, o store `sqlite` (`FILMES_DATA_STORE`, `FILMES_USERS_DB`), a troca da produção para ele e de volta, `FILMES_MAINTENANCE` e o backup da noite: `docs/agents/operations.md`.

**Migrações do banco derivado (#1834).** Ao mudar `packages/engine/src/rebuild/schema/**/*.sql`, inclusive `compact/`, atualize `SCHEMA_VERSION` em `schema-version.ts` com o número que o teste de `schemaHash()` indica. Para o deploy migrar automaticamente, acrescente a `SCHEMA_MIGRATIONS` em `packages/engine/src/rebuild/migrations.ts` uma entrada como `{ from: 123, to: 456, sql: 'CREATE INDEX filmes_por_titulo ON filmes(titulo)' }`. Substitua os números pelos hashes literais da base e do novo schema. Cada origem é única. Para uma transformação em TypeScript, use `run: (db) => db.exec(...)` no lugar de `sql`. A conexão tem as funções SQL do motor. O executor controla a transação e o `user_version`. Migre o banco já compactado e preencha os dados como o novo `rebuild` faria. As migrações do `users.sqlite` ficam em `USERS_MIGRATIONS` (`src/data/DataStore.ts`).

Rode `node scripts/verify-migrations.ts origin/spec/1831-deploy`, trocando o último argumento pelo ramo de destino do PR. Como o CI, ele monta a fixture com o motor da base comum, migra uma cópia e compara o schema e os dados de cada tabela com uma reconstrução do checkout atual. Use só a fixture. Na VPS, o deploy usa o backup online do SQLite (inclui o WAL), migra a cópia e só troca após o novo app passar em `/saude` e o Nginx aceitar a configuração. Se a migração falhar, o banco anterior continua no ar. O rollback usa o banco compatível entre o atual e o anterior, sem migrar de volta. Sem caminho de migração e sem alterar o registro de migrações, o CI avisa e o deploy recusa a troca. Nesse caso, depois do merge, rode `git -C <filmes-dados> pull` e `pnpm db:publish --build` a partir daquele commit para publicar imagem e banco juntos (#258).

Para brincar com a fixture, os testes já montam o banco: `useFixture()` no Vitest e, no app, o `frontend/e2e/servers.ts` mostra as variáveis que sobem o app sobre ela.

As fontes sob demanda leem a chave de `FILMES_OMDB_CHAVE`, `FILMES_DDD_CHAVE` e `FILMES_TMDB_CHAVE` (e as Notícias, de `FILMES_GUARDIAN_CHAVE`: sem ela, a seção não aparece, e nada do Guardian fica guardado por 24 horas); sem chave, a Recomendação sai com um aviso em `warnings`. As respostas ficam em `FILMES_CACHE` (ou `<banco>-cache.sqlite`), que o `rebuild` não apaga. Cada fonte diz por quanto tempo valem (30 dias a OMDb, até seis meses o TMDB), e o servidor no ar limita o tamanho do arquivo (`docs/agents/operations.md`). Com `FILMES_GRAVACOES=tests/fixture/gravacoes`, as fontes leem respostas gravadas em vez da rede, como nos testes. Falha passageira é tentada até 3 vezes; se persistir, a fonte fica desligada até o fim da execução.

Um erro do motor sai como `{"error": {"code", "message"}}`, com código de saída diferente de 0; código 2 é uso inválido (`invalid_usage`).
