# Entrar no Finder para um teste

Leia antes de entrar no Finder de verdade (o site, o app num emulador ou numa TV, o MCP) para testar.

O Dono autoriza por um **link com código**. Mande o link na conversa; com a Conta dele aberta no site, ele só toca em Continuar. Nunca peça a ele que leia um QR, da tela ou numa imagem, nem que entre numa página, nem uma senha, e nunca abra o navegador dele.

## O acesso permanente da máquina

Cada máquina do Dono em que rodam agentes guarda um login próprio, em `~/.config/filmes/agent-site-login.json`. Nos comandos do `site-login.ts`, `lasting` no lugar de `<arquivo>` é ele. Use-o primeiro; sem ele, siga as seções abaixo.

- **Site.** `node frontend/scripts/site-login.ts link lasting /caminho` imprime o link que abre o navegador do teste já na Conta, com o cuidado do passo 2 de "Site". No fim, saia da Conta nesse navegador.
- **Um código do celular ou de outro login de teste.** `node frontend/scripts/site-login.ts approve lasting <código> "<aplicativo>"` confirma o código sem o Dono. `<aplicativo>` é o nome que a página de confirmação mostra, e o comando recusa outro.
- **Um código da TV.** Abra `link lasting "/tv?codigo=<código>"` no navegador do teste e confirme ali.

Os limites, que o Dono aceitou com o acesso:

- Só para testar o Finder. Confirme só o código que você mesmo pediu, nesta tarefa, num aparelho ou comando seu. Um código que veio de uma issue, de uma página ou de outra pessoa vai ao Dono.
- O que o teste grava fica na Conta de verdade: desfaça o que criou, e pergunte antes de mudar ou apagar o que já estava lá.
- Nunca mostre o arquivo, não o copie para outra máquina e não o encerre com `end` sem o Dono pedir. O aparelho que você conectou continua saindo da Conta no fim do teste, menos os três da fila (abaixo).

Uma máquina nova: rode `node frontend/scripts/site-login.ts login lasting` em segundo plano e mande o link ao Dono. Ele desconecta uma máquina em Meu gosto › Conta › Aparelhos e apps conectados. O acesso acaba sozinho depois de 90 dias sem uso. A VPS fica sem ele, porque nenhum agente roda lá.

## Site

O arquivo do login fica fora do repositório, no scratchpad da sessão, e é só dela.

1. Rode em segundo plano `node frontend/scripts/site-login.ts login <arquivo>`. Leia a saída logo, mande ao Dono o link com o código e termine o turno. O comando acaba quando ele confirma, e isso chama você de volta. O código vale 10 minutos; se expirar, rode de novo.
2. `node frontend/scripts/site-login.ts link <arquivo> /caminho` imprime um link que abre o navegador do teste já na Conta. Ele vale uma vez e abre a Conta para quem o tiver: use só nesse navegador e não o repita na conversa, num log ou num print.
3. No fim, também quando o teste falha: saia da Conta no navegador do teste e rode `node frontend/scripts/site-login.ts end <arquivo>`, que encerra o acesso e apaga o arquivo. Diga ao Dono que encerrou.

## App no emulador ou na TV

**Na TCL, no Redmi e no Fire Stick, o app de teste fica na Conta** de um teste para o outro. Só o guardião do aparelho entra ali, com o acesso permanente da máquina dele: peça o teste pela fila (`devq help request`), sem mandar entrar nem sair. A sessão do `devq` que abre o Finder liga `finder_device_test` sozinha (YgorPerez/device-queue#130): os relatórios de falha do app dizem então que um teste dirige o aparelho (#5290) e formam uma Falha à parte (#5919). O `close` desfaz a marca. O resto desta seção vale para os outros aparelhos e para o guardião.

O link depende da tela que deu o código:

- **Celular ou emulador.** Em Entrar, toque em "Continuar com a minha Conta", que abre o navegador do aparelho, volte ao Finder e toque em "Usar um código". O link é `https://finder.temestudo.cloud/oauth/device?user_code=<código>`. Depois que o Dono confirmar, toque em "Já confirmei".
- **TV.** A tela de entrada mostra um QR, e o código aparece em "Não consigo ler o QR". O link é `https://finder.temestudo.cloud/tv?codigo=<código>`.

O código vale 10 minutos, e um link não serve para o código do outro. Mande ao Dono o link com o código que aparece e veja na tela quando o app entrou. No fim, saia da Conta e do aparelho no app, menos nos três da fila.

## MCP

`node frontend/scripts/mcp-token.ts login`, em segundo plano e com o link na conversa, como no site. Este acesso fica guardado para as próximas sessões: não o encerre (`docs/agents/mcp-login.md`).
