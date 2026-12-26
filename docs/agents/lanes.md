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
