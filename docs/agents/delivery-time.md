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
- CI une os intervalos dos jobs observados de pr.yml, incluindo novas tentativas, entre a abertura e o merge ou fim da janela. Entra pelo número do PR ou, na ausência dele, por um único PR correspondente ao número do ticket no ramo. Sem jobs identificáveis ou com horários incompletos, a medida fica ausente. A retenção do GitHub e vínculos incompletos podem reduzir a cobertura.
- Cada consulta paginada tem teto de dez páginas de cem registros. Se atingir o teto, o comando falha para evitar resultados truncados. Use janelas recentes e curtas. Os testes reproduzem a consulta sem rede com `pnpm exec vp test run scripts/delivery-time.test.ts`, usando `--fixture` e um Git temporário.
