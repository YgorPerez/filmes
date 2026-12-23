# Ficha na Chrome Web Store

O que o dono preenche no [painel do desenvolvedor](https://chrome.google.com/webstore/devconsole) para publicar a extensão (#3116). A conta de desenvolvedor pede uma taxa única e a verificação em duas etapas.

1. `pnpm extension:build` escreve o `packages/extension/dist/finder-extension.zip`. Envie esse arquivo em "Novo item".
2. Preencha a ficha e a privacidade com os textos abaixo. O ícone é o `icon-128.png` e a captura é o `screenshot.png`, desta pasta.
3. Em "Distribuição", escolha **Não listado**: só quem tem o link instala.
4. Depois da aprovação, copie o ID do item (as 32 letras do endereço) para o `STORE_ID` de `src/store.ts`. A oferta aparece no player no deploy seguinte.

Para uma versão nova, suba o `version` do `package.json` e envie o ZIP de novo.

## Ficha

- **Nome:** Finder: áudio original
- **Categoria:** Ferramentas
- **Idioma:** Português (Brasil)
- **Descrição:**

> O Finder toca no navegador os vídeos da sua própria conta do Real-Debrid. O site do Real-Debrid não deixa outra página ler esses arquivos, e por isso o áudio original às vezes não toca: o navegador só abre a primeira faixa, e não abre som Dolby.
>
> Com esta extensão, a página do Finder lê o arquivo e toca a faixa que você escolher, sem depender do conversor do Real-Debrid.
>
> Ela só age na página do Finder e só nos links do Real-Debrid. Não tem tela, não coleta dados e não muda nenhum outro site.

## Privacidade

- **Finalidade única:** deixar a página do Finder ler os links de vídeo do Real-Debrid que ela toca, para o áudio original funcionar no navegador.
- **`declarativeNetRequestWithHostAccess`:** acrescenta às respostas do Real-Debrid o cabeçalho que permite à página do Finder lê-las (CORS). A regra é fixa e vale só para pedidos feitos pela página do Finder.
- **Acesso a `*.real-debrid.com`:** é de onde vêm os vídeos cujas respostas recebem o cabeçalho.
- **Acesso a `finder.temestudo.cloud`:** é a única página atendida. Um script de uma linha diz a ela que a extensão está instalada, e em que versão.
- **Código remoto:** não usa.
- **Dados do usuário:** não coleta, não guarda e não envia nenhum. Marque as três declarações de uso.
- **Política de privacidade:** https://finder.temestudo.cloud/privacidade
