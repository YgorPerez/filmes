# A rotina das Falhas

De hora em hora, no PC do Dono, `frontend/scripts/routine/main.ts` pergunta ao site se há Falha nova. Só quando há, um agente a repete e a corrige, e o script publica (#2933). Decisões: fim de `docs/decisions/operations.md`.

## Operar

```sh
pnpm failures:routine install   # os dois checkouts dela e as unidades do systemd, desligadas
systemctl --user enable --now filmes-failures.timer   # liga
pnpm failures:routine pause     # pausa num passo; `resume` volta
pnpm failures:routine status    # pausada ou não, a última execução e o que espera
pnpm failures:routine run       # uma execução agora
pnpm failures:routine update    # o que o master tem e ela ainda não roda; com o sha, passa a rodar
```

A pausa vale no meio de uma execução: nada novo começa, e nada é mesclado nem publicado. O diário é `journalctl --user -u filmes-failures`. O erro inteiro fica em `error-<falha>.txt`, na pasta do estado (`~/.local/state/filmes/routine/`), porque pode citar um relatório. Quando o agente não responde, ele diz como o processo acabou e o último status da API do modelo: 429 é o limite de uso da conta, que não gasta tentativa nem começo do dia. O agente só volta a ser chamado na execução seguinte.

**O código dela só você move.** Ela tem dois checkouts na pasta do estado. Em `repo/` ela trabalha, e cada execução o leva para o `master`, com o que ela mesma mesclou. De `own/` o systemd a roda, e nenhuma execução mexe ali. O `status` diz em `behind` quantos commits mudaram os scripts dela desde então, e o `run` também avisa. Para atualizar, rode `update`, leia a lista (os merges da própria rotina vêm marcados) e rode `update <sha>` com o `tip` que ele mostrou. Atualize quando um job do CI mudar de nome ou um script dela for corrigido.

Ela precisa de:

- `~/.config/filmes/routine.env`, com permissão 600 e `CLAUDE_CODE_OAUTH_TOKEN=` (de `claude setup-token`);
- o login do MCP com a Conta de um admin (`node frontend/scripts/mcp-token.ts login`);
- o `gh` com a conta YgorPerez;
- `bwrap`, `google-chrome` e `~/.local/bin/claude`;
- para o APK: `.env.deploy` do checkout principal, as chaves de `~/.config/finder-tv/` e a pasta do último lançamento em `~/.local/share/finder-releases/`. As dependências do Gradle e do Go têm de estar baixadas neste PC, porque o build roda sem rede: depois de mudar uma delas, compile o `assembleRelease` uma vez fora do sandbox, com a sua chave.

## O caminho de uma Falha

`steps.ts` tem um passo por fase, e `state.ts` guarda a fase em `jobs/<falha>.json` antes de cada passo. A execução seguinte continua da fase gravada.

| Fase            | O que acontece                                                                                                                                                                                                | Quem confere                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `investigating` | O agente repete e corrige, até 3 rodadas por execução e 3 execuções                                                                                                                                           | `gate.ts` (`changeProblems`, `leaks`), `proof.ts`      |
| `proved`        | Push do commit provado e PR, que espera o Dono se muda uma tela; com código nativo, a trava do APK e a versão nova                                                                                            | `finder-release.ts`                                    |
| `proposed`      | Espera os checks e mescla, se não há issue `master-red` aberta                                                                                                                                                | `checksState`, `mergeProblems`                         |
| `merged`        | Espera a suíte do `master` ficar verde num commit que contém o merge, e o site dizer uma versão que o contém (`x-finder-version` em `/saude`). A suíte vermelha avisa o Dono e segura o `fixed` até uma verde | `suiteAfterMerge` (`github.ts`), git e `check-live.ts` |
| `release`       | APK em `teste` e depois em `estavel`                                                                                                                                                                          | `release.sh`                                           |
| `fixed`         | Marca a Falha como corrigida nessa versão e avisa                                                                                                                                                             |                                                        |
| `blocked`       | O PR espera o Dono mesclar ou fechar                                                                                                                                                                          |                                                        |

## O que a segura

Qualquer pessoa, sem login, pode mandar um relatório. A rotina é feita para continuar segura mesmo que o agente obedeça a quem o mandou. O `master` não tem proteção no GitHub, então cada garantia está no script:

- **Ninguém de fora escreve no prompt.** `evidence.ts` monta o que o agente lê: números, palavras de listas fixas e o que este repositório tem (a rota, o arquivo e a função). O resto vira `other`. O texto e a imagem da pessoa, o título, a Conta, o modelo do aparelho e o nome do arquivo não têm campo ali; do nome vão só os formatos (HEVC, 5.1). Uma Falha em que só há o texto de alguém fica "não repetida", sem agente e sem outro push: leia em Operações.
- **Quem é anônimo tem limite.** Uma Falha que nem o servidor nem uma Conta relatou é corrigida e publicada como as outras, mas todas elas juntas começam o agente no máximo 6 vezes por dia, depois das outras. Como qualquer um pode criar uma Conta, há também um limite de 12 começos por dia para todas, com as novas tentativas e as voltas do CI na conta. A conta não recomeça se o relógio volta, e se `starts.json` sumir ou quebrar, o dia conta como cheio. Se o relógio do PC já esteve adiantado, a conta fica com aquela data e a rotina para no limite até lá: apague `~/.local/state/filmes/routine/starts.json`, e ela volta no dia seguinte. O risco que o Dono aceitou em 2026-12-23: um estranho pode escolher onde o agente mexe e, se o levar a escrever uma falha de segurança que passe nos testes, ela vai ao ar sem ninguém ler.
- **O agente não tem com o que publicar.** Ele roda no bubblewrap (`sandbox.ts`), sem rede, sem os arquivos do usuário, sem login e sem MCP. A única saída é o `gateway.ts`: o host do arquivo do caso e a API do modelo, com o login posto do lado de fora. Da API passa só uma conversa com as ferramentas do próprio sandbox (`model-request.ts`). Ferramenta que roda no provedor, servidor MCP, endereço para buscar e campo desconhecido são recusados.
- **O que ela mesclou não roda neste PC fora do sandbox.** O código da rotina vem de `own/`. O `prebuild` e o Gradle de um APK rodam no sandbox, sem rede e sem chave. A assinatura vem depois, sobre o APK pronto, e não executa nada da correção. O build lê os caches dos lançamentos do Dono, mas o que ele escreve ali some com o sandbox (ADR 0019).
- **O script não acredita no agente.** Ele roda os testes da correção no commit de base e na correção, e exige um que falhou antes e passa depois. O PR não roda e2e (#3001), então uma correção em `frontend/src` ou `frontend/server` precisa de um e2e próprio, que roda aqui com o `login.e2e.ts` antes do PR. O teste também é do agente: ele prova que a falha sumiu, e não que a correção é boa. O script lê do git o que mudou e recusa o que sai de `ALLOWED` (`gate.ts`): workflows, scripts, configs, pacotes e documentos esperam o Dono. Também recusa um arquivo com bytes ou marcas invisíveis.
- **O que ela mescla não roda ao lado de um segredo.** Depois do merge, o código da correção roda no CI e no site sem ninguém ler. No CI, os jobs que instalam, testam e compilam (`build` do `deploy.yml`, `export` do `app-update.yml`) não têm segredo nem token que escreve. Os que têm só recebem o resultado, e não instalam nem compilam. Nem eles nem os jobs de onde vem o que publicam leem cache, porque qualquer job pode gravar um. `gate.ts` recusa (`REFUSED`) tudo que um script ou uma config com segredo importa e o que decide quem vê o quê: `failures/`, `data/`, `rebuild/`, `runtime/` e `sqlite/` do motor, as migrações, o login e as permissões, com todo arquivo que tem uma checagem de acesso própria: `content/owner.ts`, `start.ts`, `server.ts`, `platform/profile-session.ts`, `platform/child-profile.ts`, `platform/households.ts` e a pasta `households/` do motor entre eles, com o que o motor só faz com a entrada da própria Pessoa (`ownSignIn`) e a lista das rotas (`access-inventory.test.ts`, #3676). Uma correção neles espera o Dono. O `secret-code.test.ts` lê os workflows, segue os imports e falha quando um job ou um script com segredo carrega um arquivo que a rotina pode mudar, ou quando ela pode mudar um arquivo com checagem de acesso. O site é a exceção: a correção roda nele, com o que ele guarda.
- **A rotina não acredita no site.** Cada relatório passa de novo pelo `fields.ts` do `own/` antes de ser usado, porque o código do site pode ter mudado com uma correção dela.
- **O que é da pessoa não vai a público.** O script compara o que sai com cada título do filme, cada parte do nome da Conta e cada palavra do nome do arquivo. Isso vale para a correção, a explicação, o nome dos testes, o título e o corpo do PR. Uma palavra que o repositório já tem não conta. É a segunda barreira, porque o agente não recebe nada disso.
- **Um merge por vez.** Enquanto a suíte do `master` não responde por uma correção, a próxima espera. Os checks do PR rodaram contra o `master` de quando ele foi empurrado, e não contra o de agora: repeti-los a cada merge custaria uma rodada inteira do CI, sem garantia de acabar num dia cheio. Um conflito entre os dois aparece na suíte do `master`, que segura a rotina e abre a `master-red`.
- **O merge é de um commit só.** O PR tem de ser da rotina, no commit que ela empurrou, com cada check esperado verde nele. Um check que falta conta como espera. Um job novo ou renomeado no CI do PR para o `master` entra em `ALWAYS`, `IN_PARTS` (a suíte em partes), `STORIES`, `PLANNED` (o que o plano pode pular) ou `FINDER` (`gate.ts`), senão a rotina não o exige ou espera por ele para sempre.

## Outra sessão nas Falhas

Uma tarefa agendada ou uma sessão que cuida das Falhas corrige as que ninguém está corrigindo, em vez de só resumi-las. Antes de mexer, reivindique cada uma com `pnpm failures state <id> investigating`: a rotina pega as `new` de hora em hora. Mesclar segue o `AGENTS.md`, e um APK sai só pelo pedido de lançamento.

## Os PRs dela

Valem as regras de "Issues e pull requests" do `AGENTS.md`, menos estas:

- **Sem ticket.** O ramo é `routine/failure-<n>-<…>`, o PR vai direto para o `master`, o título é `Reported failure <n>: fix <código>` e não há `Closes`. O registro é a Falha em Operações.
- **O corpo é do script:** a parte técnica do relatório, a causa nas palavras do agente e os testes que falharam antes e passam depois.
- **Tela espera o Dono.** A rotina não faz captura. Uma correção que mexe num `.tsx`, num `.css` ou num recurso de tela do Android abre o PR e fica com você: veja a tela, junte as capturas e mescle, e ela segue dali. Um texto ou uma tela que more num `.ts` ou num `.kt` não é percebido.
- **Comentários no PR não são lidos.** Com um check vermelho, o agente recebe o log até 2 vezes, e depois o PR é seu.

## Lançar um APK

A rotina publica as correções dela sozinha, com a mesma trava, sem `adb` e sem teste num aparelho. Todo outro lançamento é um pedido à fila: o guardião testa o APK no aparelho e, se tudo passa, a `IT-LT-87` publica em `teste` e depois em `estavel`. O Dono recebe a mensagem depois; ninguém pergunta antes. O formato está em `devq help request`, "A release".

1. **Tome a trava, antes de subir a versão.** No checkout do filmes na `IT-LT-87`, rode `pnpm finder:release lock "ticket <n>"`. Ele imprime a versão a usar. Se responde `busy`, espere: a trava é de outro. Se responde `{"busy":null}`, o `master` já tem uma versão que `teste` não tem, e isso também barra a rotina.
   - **Um PR com a etiqueta `device-pending` no `master` barra todos os lançamentos, os da rotina também.** O comando diz quais. Tire a etiqueta quando a medida do PR passar ou o conserto dela entrar. O `publish` confere de novo o commit. Decisão do Dono de 2026-12-30 (#5903).
   - **De outra máquina**, peça a um agente de lá que rode só esse comando e devolva a saída: `t3_environment_links` dá o `environmentId` da `IT-LT-87`, que vai em `target.environmentId` do `delegate_task`. A trava é um arquivo daquela máquina: tomada noutro PC, não vale.
2. **Mescle no `master`** a versão que ele deu, em `packages/finder/app-version.json`, e compile o APK desse commit.
3. **Envie o pedido** com `release_commit` (o SHA completo no `master`), `release_lock` (o nome da trava, igual ao do passo 1) e `release_notes` (as novidades, em português). Sem as notas, o `versions.json` diria que uma falha foi corrigida.
4. **Espere com `devq wait`.** Publicado, a trava se solta sozinha. Se o pedido fecha sem lançar, ela continua sua: conserte no `master` com a mesma versão e peça de novo com a mesma trava. Para desistir, reverta a versão no `master` e só então rode `pnpm finder:release unlock "ticket <n>"`; soltar antes trava os lançamentos de todos. Se parou no meio da publicação, a mensagem ao Dono diz o que `teste` e `estavel` têm. Enquanto `teste` não tem a versão, um commit corrigido com ela é compilado de novo. Depois, o `publish` só aceita o commit que já está em `teste` e recusa outro, porque uma versão publicada não muda: resolva com o Dono se ela segue para `estavel` ou se a correção sai numa versão nova.

O build guarda para o próximo o cache do Gradle e o do `ccache` (o C++ do React Native), em `build-cache/` na pasta dos lançamentos. Só um lançamento começado pelo Dono, ou por uma sessão dele, escreve ali. Ele se esvazia sozinho uma semana depois de começar e no primeiro build depois de um revert. Um commit que desfaz uma mudança sem dizer "revert" na mensagem não é percebido: rode `pnpm finder:release empty-cache`. O `ccache` vem do pacote do Ubuntu (`sudo apt-get install ccache`); sem ele, o build funciona e demora mais. O porquê está no ADR 0019.
