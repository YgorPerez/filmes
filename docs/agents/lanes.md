# Lanes

Uma lane é um worktree permanente com o próprio `node_modules`, em `filmes-lanes/lane-<n>`, ao lado do checkout principal. O `scripts/lane.ts` as cria, entrega e libera.

```sh
node scripts/lane.ts take ticket/<n>-<nome> [<base>]  # imprime o caminho; a base de um ramo novo é origin/master
node scripts/lane.ts list                             # cada lane, o ramo e o que ela tem sem envio
node scripts/lane.ts release <número>                 # libera; o ramo continua existindo
```

- `take` devolve a lane que já está no ramo, ou uma livre, ou abre outra. O `pnpm install` só roda quando o `pnpm-lock.yaml` mudou desde o último na lane.
- Ela só está livre sem ramo, sem arquivo mudado e sem commit fora do `origin`. O `release` recusa a que tem trabalho sem envio: faça commit e push antes.
- O limite é da máquina: `git config filmes.lanes <n>` no clone. São 2 no `ygor-note` (o padrão), 4 na `WIN-6M5JNNS9AOU` e 6 na `IT-LT-87`. Decisão do Dono de 2026-12-26 (#3866).
- Uma lane nova pede memória, disco e CPU de sobra, e a recusa diz qual leitura faltou. Espere, ou use outra máquina.
- Os worktrees de fora do `filmes-lanes/` não são lanes: o script não os vê.

## Eventos do trabalho (#4367)

Em um ramo `ticket/<n>-<nome>`, o `take` registra `lane-requested` e, depois da instalação, `lane-acquired`. Uma recusa por falta de vaga ou de recursos registra `wait machine-capacity`. Outra falha registra `wait failure`. O `release` só libera a lane. Registre o fim do trabalho explicitamente, mesmo quando não precisar de lane.

Exemplo de uma sequência, com o `take` entre os dois primeiros comandos e uma pausa por cota durante o trabalho.

```sh
node scripts/work-events.ts record 4367 ready
node scripts/work-events.ts record 4367 start
node scripts/work-events.ts record 4367 wait quota
node scripts/work-events.ts record 4367 resume
node scripts/work-events.ts record 4367 review
node scripts/work-events.ts record 4367 finish
node scripts/work-events.ts export
```

O último argumento opcional de `record` é o instante UTC original, como `2026-12-27T11:30:00.000Z`. Use-o para reenviar o mesmo evento. Sem ele, vale a hora da gravação. Só `wait` leva um motivo, obrigatório e limitado a `dependency`, `quota`, `machine-capacity`, `review`, `human-decision` ou `failure`. Use apenas o número positivo do ticket. Não inclua nomes, caminhos ou mensagens.

O comando `export` e `workEvents(folder).export()` de `scripts/work-events.ts` entregam o mesmo `WorkExport`. Exemplo com uma espera em aberto.

```json
{
  "version": 1,
  "events": [
    {
      "ticket": 4367,
      "at": "2026-12-27T11:30:00.000Z",
      "transition": "wait",
      "reason": "quota"
    }
  ]
}
```

Cada clone compartilha um SQLite entre as lanes no diretório Git comum. A gravação é atômica. O limite é de 8192 páginas (normalmente 32 MiB). Se falhar, o comando explícito sai com erro e o gerenciador avisa sem impedir o uso da lane. O histórico pode estar incompleto.

O `export` elimina apenas repetições exatas de ticket, instante, transição e motivo. Dois `wait quota` em instantes diferentes ficam na saída, pois outro clone pode ter registrado um `resume` entre eles.

Passe todas as exportações juntas a `replayWorkEvents([a, b])`. A função ordena por `at`, preserva a ordem local nos empates e elimina repetições exatas entre clones. Só então mantém o primeiro evento de cada sequência de transição e motivo iguais por ticket. Guarde as exportações originais para incluir novos históricos. Conte a espera apenas de `wait` até o próximo evento daquele ticket quando for `resume`. Com limites ausentes ou ordem ambígua entre clones, a duração é desconhecida.
