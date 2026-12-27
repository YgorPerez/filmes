# Tempo até a publicação

Com o gh da conta YgorPerez e o histórico completo de origin/master atualizado, rode na raiz do repositório. O comando só consulta metadados por GET e lê o Git local. Omitir `--json` mostra o resumo em horário de Brasília.

```sh
node scripts/delivery-time.ts --from 2026-12-27T09:50:00Z --to 2026-12-27T10:15:00Z --json
```

Na consulta de 27/12/2026 acima, a #4274 chegou pelo PR #4278 à verificação do run 52092159681 às 07h11min03s de Brasília. Foram 471 s até o PR, 258 s até o merge (180 s com CI em execução), 0 s até master e 419 s até a publicação. O total foi 1.148 s. As #4275 e #4277 ainda estavam sem PR nessa janela. A amostra de uma entrega não permite concluir uma tendência.

## Como ler a versão 1

- `tickets` inclui cada issue criada a partir de `from` e antes de `to`, com eventos observados até esse limite exclusivo. Use `issue` como chave. Os horários são UTC. Cada campo de `seconds` sem evidência vale null. Em `summary`, cada etapa tem tamanho da amostra, ausências e percentis pelo posto inteiro imediatamente superior ou igual a p × n.
- O vínculo vem de linhas explícitas como `Ticket #123` e `Closes #123` no título ou corpo. Havendo mais de um PR, vale o primeiro merge na janela ou, sem merge, o primeiro PR. O histórico de primeiro pai identifica a entrada em master. No merge direto vale o horário do GitHub. Em lote vale o horário do commit de integração.
- A publicação exige um job publish ou publish-retry bem-sucedido com a etapa Verify the live site bem-sucedida em um descendente ou no próprio commit. Mede a primeira verificação, sem inferir adoção ou permanência em produção.
- CI une os intervalos dos jobs observados de pr.yml e finder.yml, contando uma única vez o tempo sobreposto entre workflows, pushes e novas tentativas, entre a abertura e o merge ou fim da janela. Entra pelo número do PR ou, na ausência dele, por um único PR correspondente ao número do ticket no ramo. Sem jobs identificáveis ou com horários incompletos, a medida fica ausente. A retenção do GitHub e vínculos incompletos podem reduzir a cobertura.
- A coleta percorre issues e PRs em ordem de criação até o fim da janela. Ao receber mil execuções do mesmo workflow, divide o período em intervalos sem sobreposição e reúne as execuções antes de associar os jobs. Se um único segundo atingir mil execuções, a consulta falha explicitamente. Os testes reproduzem a consulta sem rede com `pnpm exec vp test run scripts/delivery-time.test.ts`, usando `--fixture` e um Git temporário.

## Comparação de duas semanas

1. Antes da mudança, fixe a capacidade disponível (horas de agentes, runners e lanes), o critério de aceite pelo Dono e o porte estimado de cada entrega. Use S para uma alteração local, M para várias partes de um cliente e L para vários sistemas. Atribua um ID numérico estável por funcionalidade e repita-o em todos os tickets dela. Mantenha o porte original mesmo que divida o trabalho.
2. Registre os [eventos de trabalho](lanes.md) em cada clone. No fim dos sete dias, guarde a saída de `delivery-time.ts --json` da semana em UTF-8 fora do repositório. Por exemplo, use `--from 2026-12-07T03:00:00Z --to 2026-12-14T03:00:00Z`. Repita depois da mudança com a mesma capacidade, mesmo dia e hora inicial e mais sete dias completos. Consulte cada semana inteira, inclusive para períodos históricos. Somar relatórios diários perderia publicações do dia seguinte.
3. Guarde a saída de `node scripts/work-events.ts export` de cada clone. Acompanhe cada publicação por mais sete dias. Registre os dados abaixo com horários UTC em milissegundos. Use apenas IDs, códigos, horários e contagens. Mantenha os arquivos locais, sem nomes, logs, textos, caminhos privados ou credenciais.
4. Monte um JSON com `baseline` e `followUp` contendo os dois relatórios integrais, `work` contendo a lista de exportações e os dois campos do exemplo abaixo. Rode `node scripts/delivery-comparison.ts < comparison.json` no Bash ou `Get-Content -Raw comparison.json | node scripts/delivery-comparison.ts` no PowerShell. Para reproduzir sem rede a reserva na fila e a comparação a partir das saídas dos comandos, com Git temporário, custo ausente e semana incompleta, rode `pnpm exec vp test run scripts/delivery-time.test.ts scripts/delivery-comparison.test.ts`.

```json
{
  "observations": [
    {
      "issue": 12,
      "client": "web",
      "size": "S",
      "feature": 7,
      "runnerCents": 0,
      "agentCents": null,
      "failures": 1,
      "reversals": 0,
      "observedThrough": "2026-12-21T03:00:00.000Z",
      "reworkAt": ["2026-12-12T12:00:00.000Z"]
    }
  ],
  "features": [
    {
      "id": 7,
      "client": "web",
      "size": "S",
      "target": "spec",
      "acceptedAt": "2026-12-10T16:00:00.000Z"
    }
  ]
}
```

Uma observação por ticket. Use `web`, `android`, `tv`, `extension`, `engine`, `tooling` ou `multi`. O alvo vem do PR. Conte execuções que falharam e reversões confirmadas na janela, atribuindo cada ocorrência e custo medido em centavos de dólar uma única vez. Omita o que desconhece. Zero exige medição. Em `features`, inclua todas as funcionalidades aceitas nas duas semanas, mesmo sem ticket criado nelas, e as funcionalidades dos tickets observados. Use uma linha por ID para as duas semanas juntas. Fixe cliente, porte e alvo da funcionalidade (`master` ou `spec`) antes de dividir o trabalho. Registre o primeiro aceite explícito, use null para uma funcionalidade confirmadamente sem aceite e omita o registro se desconhecido. Publicação sozinha não comprova aceite.

### Leitura do resultado v1

- Cada semana acompanha os tickets criados nela até o fim exclusivo. `open` conta os sem publicação verificada. Veja os percentis em segundos do tempo total e do CI junto de `n` e `missing`. A semana traz limites UTC e em Brasília.
- `accepted` conta cada funcionalidade na semana do primeiro aceite, do início inclusivo ao fim exclusivo. Vale a data de aceite mesmo que o trabalho tenha começado antes das duas semanas. Só a classificação da funcionalidade determina seu grupo. Abrir outro ticket ligado ao mesmo ID não muda o volume. Se faltar vínculo ou decisão, consulte o mínimo conhecido em `knownAccepted`. Um aceite sem classificação entra no total semanal e em `unclassifiedAccepted` e impede o cálculo das razões por grupo.
- `acceptedRatio` divide o volume posterior pelo inicial para semanas completas e alinhadas, por cliente, porte e alvo (master ou spec). A base precisa ter ao menos um aceite no grupo. Com o registro completo, uma semana posterior sem aceites no grupo dá razão zero, mesmo sem tickets novos. Se faltar vínculo ou decisão em qualquer semana, todas as razões ficam em null, pois só a funcionalidade determina o grupo do aceite. Confira `unclassified`, a cobertura e a capacidade antes de interpretar a razão. Uma amostra pequena ou uma queda no P50 do CI não demonstra ganho de 10 vezes. O comando não infere causalidade nem certifica ganho.
- `measured` soma os valores disponíveis e `total` exige cobertura integral. Uma espera vai de wait ao resume imediatamente seguinte. Empates e intervalos incompletos invalidam a medida do ticket. Zero sem espera exige início e fim registrados.
- `rework7d` conta em `affected` cada ticket publicado com ao menos uma correção desde a publicação até antes de completar 168 horas. Informe `reworkAt: []` quando conferiu e não houve correção. Só entram em `n` os acompanhados pelo período inteiro com essa lista. Os demais publicados ficam em `missing`. Reexecute após completar a observação, sem alterar os cortes originais.
