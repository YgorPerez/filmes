# Lanes

Uma lane é um worktree permanente com o próprio `node_modules`, em `filmes-lanes/lane-<n>`, ao lado do checkout principal. O `scripts/lane.ts` as cria, entrega e libera.

```sh
node scripts/lane.ts take ticket/<n>-<nome> [<base>]  # imprime o caminho; a base de um ramo novo é origin/master
node scripts/lane.ts list                             # cada lane, o ramo e o que ela tem sem envio
node scripts/lane.ts release <número>                 # libera; o ramo continua existindo
```

- `take` devolve a lane que já está no ramo, ou uma livre, ou abre outra. O `pnpm install` só roda quando o `pnpm-lock.yaml` mudou desde o último na lane.
- Ela só está livre sem ramo, sem arquivo mudado e sem commit fora do `origin`. O `release` recusa a que tem trabalho sem envio: faça commit e push antes.
- **Quem limita é a CPU e a memória, não um número de lanes.** Um ramo novo só recebe uma lane, livre ou nova, com 4 GB de memória livre e a CPU ocupada até o limite da máquina; a nova pede também 15 GB de disco. A lane que já está no ramo é devolvida sempre. A recusa diz qual leitura faltou: espere, ou use outra máquina. Decisão do Dono de 2026-12-27 (#4667), no lugar do limite por máquina do #3866.
- O limite da CPU é da máquina: `git config filmes.cpu <por cento>` no clone, 80 sem ele. São 90 na `IT-LT-87` e 80 na `WIN-6M5JNNS9AOU`. Decisão do Dono de 2026-12-27 (#4679).
- `git config filmes.lanes <n>` no clone é um teto opcional; `0` fecha a máquina.
- **Libere a lane assim que o trabalho estiver no `origin` e só faltar o CI ou uma revisão.** Se o CI falhar, `take` com o mesmo ramo devolve uma. Decisão do Dono de 2026-12-27 (#4667).
- Os worktrees de fora do `filmes-lanes/` não são lanes: o script não os vê.

## Escolher a máquina

**Todo trabalho novo começa pela escolha do PC.** Antes de pedir uma lane, abrir uma thread ou chamar um delegado para um ticket, leia a carga de cada máquina: `t3_environment_links` diz quais das outras respondem, e `t3_environment_read` traz em `machine` a CPU usada, a memória e o disco livres (sem `environmentId`, os da sua). Decisão do Dono de 2026-12-27 (#4679).

- Serve a que tem 4 GB de memória livre e a CPU ocupada até o limite dela. Entre as que servem, vai a que tem mais núcleos livres (`cpuCount` × a parte sem uso); no empate, a com mais memória livre.
- **Leia duas vezes, com 10 segundos entre elas, e use a segunda.** Sem uma leitura recente, a primeira mede só 0,2 segundo e já deu 0% num PC em uso. A segunda mede o intervalo entre as duas. No Windows, o Gerenciador de Tarefas costuma mostrar um número maior, porque também conta a frequência do processador: compare as máquinas sempre pelo `t3_environment_read`.
- Leia de novo a cada trabalho: a carga muda em minutos. Ao mandar vários de uma vez, conte os que você acabou de mandar.
- Continua onde está o trabalho que já tem uma lane, e o que depende da máquina: o lançamento do APK e a rotina das Falhas são da `IT-LT-87`, e um teste num aparelho USB vai para onde ele está ligado. A TCL, o Redmi e o Fire Stick recebem pedidos de qualquer máquina (`devq help request`).
- **Entram os quatro PCs:** `WIN-6M5JNNS9AOU`, `IT-LT-87`, `DESKTOP-16MM6UD` e `ygor-note`. A `vps-filmes` só recebe o que precisa rodar nela: ela tem um núcleo e serve os sites. Decisão do Dono de 2026-12-29.
- Se nenhuma serve, espere e leia de novo.
- Na outra máquina, o trabalho segue estas mesmas regras, com uma lane de lá. Não copie arquivo sem commit: envie o ramo.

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

## Reserva entre máquinas (#4373)

`node scripts/work-queue.ts plan < pedido.json` simula a escolha local, sem consultar a fila. Os comandos recebem o mesmo JSON pela entrada padrão e devolvem JSON v1. Confira sempre o campo `status`. Exemplo fictício de entrada mínima para o plano e a reserva.

```json
{
  "version": 1,
  "issue": {
    "number": 4373,
    "state": "open",
    "assignees": [],
    "issue_dependencies_summary": { "blocked_by": 0 }
  },
  "owner": "YgorPerez",
  "coordinator": "session-42",
  "account": "a",
  "model": "m",
  "base": "spec/4365-delivery",
  "branch": "ticket/4373-work-queue",
  "machines": [
    {
      "id": "win",
      "account": "a",
      "model": "m",
      "available": true,
      "limit": 1,
      "lanes": [123]
    },
    {
      "id": "linux",
      "account": "a",
      "model": "m",
      "available": true,
      "limit": 1,
      "lanes": []
    }
  ],
  "histories": [
    {
      "version": 1,
      "events": [
        {
          "ticket": 4373,
          "at": "2026-12-27T10:00:00.000Z",
          "transition": "ready"
        }
      ]
    }
  ]
}
```

- Atualize `issue` com esses quatro campos de `gh api repos/YgorPerez/filmes/issues/4373` (em `assignees`, só `login`). Confira a base do mapa e use todos os exports originais em `histories`. Cada máquina informa em `limit` quantas lanes aceita agora (as ocupadas mais as que cabem na CPU e na memória livres), os tickets das lanes ocupadas de `node scripts/lane.ts list` (0 para outra ocupação) e se tem recursos, conexão e cota. Use IDs estáveis, um coordenador distinto por sessão e a conta e o modelo escolhidos. Omita dados privados. Sem leitura atual, interrompa.
- Para gravar, todos os clones precisam do mesmo remoto Git privado e exclusivo `work-queue`, com leitura e escrita no mesmo endereço e sem exclusão ou push forçado de `queue-v1`. Restrinja a escrita aos coordenadores de confiança. Os IDs declarados servem para conferir a continuidade da sessão. O controle de acesso é o do remoto. Use um repositório separado do projeto, sem automações de deploy. Antes de operações de rede, execute `gh auth switch -u YgorPerez`.
- Troque `plan` por `claim` para reservar. Cada escrita avança uma única referência por fast-forward. Só `claimed` permite assumir a issue, conferir novamente responsável e dependências e pedir a lane na máquina indicada com `node scripts/lane.ts take ticket/4373-work-queue origin/spec/4365-delivery`. A fila conta as reservas ainda sem lane. A decisão final de capacidade continua com o gerenciador. A CLI não atribui issues, inicia agentes nem cria worktrees.
- Eventos distintos do mesmo ticket empatados no último instante impedem a reserva. Atualize as exportações e registre a decisão real com horário posterior.
- Se a issue já tem o responsável e a tentativa de obter a lane falhou antes do primeiro commit, confira que ninguém iniciou o trabalho. Atualize a lista de todas as máquinas, inclusive a original. Sem lane do ticket e com `lane-requested` seguido de `wait machine-capacity` ou `wait failure` após a reserva, use `pause` com a revisão ativa e sem `checkpoint`. Resolva a espera, registre `resume` e use `resume` com a revisão da pausa, ainda sem SHA e com a mesma identidade. Confira de novo as lanes e a atribuição antes de cada comando. Só tente obter a lane após `resumed`.
- Guarde `revision` a cada escrita. Para interromper, confirme que o trabalho parou, envie o commit do ramo e registre `wait quota` ou o motivo real. Passe a revisão e o SHA completo publicado em `checkpoint` para `pause`. Uma lane ainda ocupada continua na lista. Para retomar, verifique o mesmo responsável único, coordenador, conta, modelo, base e ramo. Consulte `inspect`, confira o SHA atual do ramo remoto, registre `resume` após resolver a espera e use `resume` com esse SHA e a revisão da pausa. Só `resumed` autoriza continuar no mesmo ramo. Se a lane já existe, reutilize-a. Ao concluir, registre `finish` e execute `finish` com a revisão ativa. A reserva deixa de consumir vaga e o ticket fica marcado como concluído.
- Em `conflict`, `stale`, `unavailable` ou perda de resposta, pare. A escrita pode ter chegado. Confira a atribuição no GitHub e use `inspect` com o coordenador original. Uma reserva ativa não expira.
- Se a resposta do `claim` se perdeu antes da atribuição, o coordenador original pode consultar `inspect` com os mesmos IDs e ramos. Confirme que ninguém iniciou o trabalho, atualize todas as lanes, os eventos e a issue e passe a `revision` consultada para `cancel`. Vale mesmo se a issue fechou antes da atribuição. Só vale para uma reserva feita sem responsável, ainda sem atribuição, com o mesmo evento `ready` e sem lane do ticket. O cancelamento libera a vaga por escrita atômica na fila. Não altera o GitHub nem autoriza trabalho. A fila e o GitHub não compartilham uma transação. Após `cancelled`, releia a issue antes de um novo `claim`. Se surgiu outro responsável, pare e preserve a atribuição.
- Antes de recuperá-la via `pause`, confirme que ninguém continua trabalhando e que o commit está salvo. Se houver dúvida, peça decisão ao Dono. Nunca deduza permissão de um plano ou de uma consulta.

Reproduza sem rede com `pnpm exec vp test run scripts/work-queue.test.ts`. O teste usa dois clones temporários e um remoto bare local.
