# Entrar no Finder para um teste

Leia antes de entrar no Finder de verdade (o site, o app num emulador ou numa TV, o MCP) para testar.

O Dono autoriza por um **link com código**. Mande o link na conversa; com a Conta dele aberta no site, ele só toca em Continuar. Nunca peça a ele que leia um QR, da tela ou numa imagem, nem que entre numa página, nem uma senha, e nunca abra o navegador dele.

## Site

O arquivo do login fica fora do repositório, no scratchpad da sessão, e é só dela.

1. Rode em segundo plano `node frontend/scripts/site-login.ts login <arquivo>`. Leia a saída logo, mande ao Dono o link com o código e termine o turno. O comando acaba quando ele confirma, e isso chama você de volta. O código vale 10 minutos; se expirar, rode de novo.
2. `node frontend/scripts/site-login.ts link <arquivo> /caminho` imprime um link que abre o navegador do teste já na Conta. Ele vale uma vez e abre a Conta para quem o tiver: use só nesse navegador e não o repita na conversa, num log ou num print.
3. No fim, também quando o teste falha: saia da Conta no navegador do teste e rode `node frontend/scripts/site-login.ts end <arquivo>`, que encerra o acesso e apaga o arquivo. Diga ao Dono que encerrou.

## App no emulador ou na TV

O link depende da tela que deu o código:

- **Celular ou emulador.** Em Entrar, toque em "Continuar com a minha Conta", que abre o navegador do aparelho, volte ao Finder e toque em "Usar um código". O link é `https://finder.temestudo.cloud/oauth/device?user_code=<código>`. Depois que o Dono confirmar, toque em "Já confirmei".
- **TV.** A tela de entrada mostra um QR, e o código aparece em "Não consigo ler o QR". O link é `https://finder.temestudo.cloud/tv?codigo=<código>`.

O código vale 10 minutos, e um link não serve para o código do outro. Mande ao Dono o link com o código que aparece e veja na tela quando o app entrou. No fim, saia da Conta e do aparelho no app.

## MCP

`node frontend/scripts/mcp-token.ts login`, em segundo plano e com o link na conversa, como no site. Este acesso fica guardado para as próximas sessões: não o encerre (`docs/agents/mcp-login.md`).
