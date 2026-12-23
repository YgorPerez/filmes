# A rotina das Falhas

De hora em hora, no PC do Dono, `frontend/scripts/routine/main.ts` pergunta ao site se há Falha nova. Só quando há, um agente a repete e a corrige, e o script publica (#2933). Decisões: fim de `docs/decisions/operations.md`.

## Operar

```sh
pnpm failures:routine install   # o clone dela e as unidades do systemd, desligadas
systemctl --user enable --now filmes-failures.timer   # liga
pnpm failures:routine pause     # pausa num passo; `resume` volta
pnpm failures:routine status    # pausada ou não, a última execução e o que espera
pnpm failures:routine run       # uma execução agora
```

A pausa vale no meio de uma execução: nada novo começa, e nada é mesclado nem publicado. O diário é `journalctl --user -u filmes-failures`. O erro inteiro fica em `error-<falha>.txt`, na pasta do estado (`~/.local/state/filmes/routine/`), porque pode citar um relatório.

Ela precisa de:

- `~/.config/filmes/routine.env`, com permissão 600 e `CLAUDE_CODE_OAUTH_TOKEN=` (de `claude setup-token`);
- o login do MCP com a Conta de um admin (`node frontend/scripts/mcp-token.ts login`);
- o `gh` com a conta YgorPerez;
- `bwrap`, `google-chrome` e `~/.local/bin/claude`;
- para o APK: `.env.deploy` do checkout principal, as chaves de `~/.config/finder-tv/` e a pasta do último lançamento em `~/.local/share/finder-releases/`.

## O caminho de uma Falha

`steps.ts` tem um passo por fase, e `state.ts` guarda a fase em `jobs/<falha>.json` antes de cada passo. A execução seguinte continua da fase gravada.

| Fase            | O que acontece                                                                                                                                                                                                | Quem confere                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `investigating` | O agente repete e corrige, até 3 rodadas por execução e 3 execuções                                                                                                                                           | `gate.ts` (`changeProblems`, `leaks`), `proof.ts`      |
| `proved`        | Push do commit provado e PR; com código nativo, a trava do APK e a versão nova                                                                                                                                | `finder-release.ts`                                    |
| `proposed`      | Espera os checks e mescla, se não há issue `master-red` aberta                                                                                                                                                | `checksState`, `mergeProblems`                         |
| `merged`        | Espera a suíte do `master` ficar verde num commit que contém o merge, e o site dizer uma versão que o contém (`x-finder-version` em `/saude`). A suíte vermelha avisa o Dono e segura o `fixed` até uma verde | `suiteAfterMerge` (`github.ts`), git e `check-live.ts` |
| `release`       | APK em `teste` e depois em `estavel`                                                                                                                                                                          | `release.sh`                                           |
| `fixed`         | Marca a Falha como corrigida nessa versão e avisa                                                                                                                                                             |                                                        |
| `blocked`       | O PR espera o Dono mesclar ou fechar                                                                                                                                                                          |                                                        |

## O que a segura

O `master` não tem proteção no GitHub, então cada garantia está no script:

- **O agente não tem com o que publicar.** Ele roda no bubblewrap (`sandbox.ts`), sem rede, sem os arquivos do usuário, sem login e sem MCP. A única saída é o `gateway.ts`: a API do modelo, com o login posto do lado de fora, e o host do arquivo do caso. O que ele escreve fica numa camada sobre o clone.
- **O script não acredita no agente.** Ele roda os testes da correção no commit de base e na correção, e exige um que falhou antes e passa depois. O PR não roda e2e (#3001), então uma correção em `frontend/src` ou `frontend/server` precisa de um e2e próprio, que roda aqui com o `login.e2e.ts` antes do PR. Lê do git o que mudou e recusa o que sai de `ALLOWED` (`gate.ts`): workflows, scripts, configs, pacotes e documentos esperam o Dono.
- **O merge é de um commit só.** O PR tem de ser da rotina, no commit que ela empurrou, com cada check esperado verde nele. Um check que falta conta como espera. Um job novo ou renomeado no CI do PR para o `master` entra em `ALWAYS`, `PLANNED` (o que o plano pode pular) ou `FINDER` (`gate.ts`), senão a rotina não o exige ou espera por ele para sempre.
- **O texto do relatório é prova.** Ele entra no prompt entre as marcas do `show --fenced`, e só as palavras fixas da resposta do agente mudam o que o script faz.

## Lançar um APK à mão

A trava é uma só para as sessões deste PC: `pnpm finder:release lock <quem>` antes de subir a versão em `app-version.json`, e `unlock <quem>` no fim. Se ela já é de outro, espere. A rotina também não começa um lançamento enquanto o `master` tem uma versão que `teste` ainda não tem.
