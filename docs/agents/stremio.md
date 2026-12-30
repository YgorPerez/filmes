# Comparar o Finder Web com o Stremio Desktop no Windows

Use a máquina WIN-6M5JNNS9AOU e o kit local do Stremio Desktop 5.0.31 instrumentado. O kit fica fora do Git. Se não o encontrar, confira a máquina e o usuário. Registre a falta do kit como bloqueio. Uma consulta ao catálogo ou ao Stremio Web não comprova reprodução no Desktop.

## Preparar

1. Leia [o acesso do Finder](finder-login.md). Use o mesmo PC e rede nas duas medições. Registre versões do cliente e servidor, provedores sem dados da conta, resolução e estado do cache. Use mídia autorizada. Não interrompa uma sessão aberta do Dono.
2. Com o Stremio fechado, rode no PowerShell em segundo plano. O primeiro comando de execução apenas testa o WebView2 e fecha a porta. O segundo mantém a cópia oculta por 900 segundos. Rode um teste por vez.

```powershell
$kit = "$env:USERPROFILE\stremio-analysis-5351\Reteste"
Get-Content "$kit\LEIA-ME.md" -Encoding UTF8
& "$kit\Retestar.ps1"
& "$kit\Retestar.ps1" -Idioma ja -Segundos 900
```

3. Use `ja` para Black Clover e `en` para The Body e Rick and Morty. O padrão usa um perfil de teste separado. Só acrescente `-PerfilLocal` com autorização para usar a sessão instalada e gravar progresso pessoal. Não copie perfis, credenciais ou cookies. O limite do script é 2.100 segundos.
4. Enquanto o script roda, em outro processo local, use o Playwright do frontend. Passe a `chromium.connectOverCDP` apenas o endereço temporário em 127.0.0.1 impresso como `Playwright local`. No contexto existente, escolha a página de host `web.stremio.com` dentro do WebView2. Não abra outro navegador para o Stremio. O script não escolhe nem inicia a mídia. Não exponha a porta, que permite controlar a sessão.

## Medir

- Siga [#5567](https://github.com/YgorPerez/filmes/issues/5567). Para Final Declaration, confira título, data e número absoluto 183. É S05E13 no Finder e S02E13 no Stremio. Para os demais casos use The Body S01E05 e E06 e Rick and Morty S01E03, S01E04 e S09E03. Recarregue a lista ao trocar de episódio. Confira de novo no player o título, o episódio e a duração. Registre clipes e episódios errados como tentativas inválidas para o par.
- Separe seleção automática de arquivo idêntico escolhido manualmente. Alterne a ordem e repita os pares. Marque o instante do Play ou da confirmação da fonte em milissegundos Unix antes do clique. Inclua esperas, trocas, falhas e cancelamentos. Não reinicie o relógio na recuperação. Meça dez minutos de estabilidade após o início.
- Confira a faixa original selecionada antes de contar sucesso. Nunca use dublagem. Selecione PT-BR quando disponível e continue sem legenda se faltar. O parâmetro de idioma e a listagem não garantem a faixa real.
- Leia `resultados\<execução>\metrics.jsonl` no kit. Cada linha traz, em ordem, instante Unix em ms, posição e duração em segundos, altura, quadro estimado, pausa por cache, pausa, PTS de áudio, presença de legenda no mpv, faixas, tipo de quadro, saída de vídeo configurada e taxa de amostragem. Cada faixa traz tipo, ID, idioma e seleção. Compare amostras sucessivas de posição, quadro e PTS. Verifique as pausas e as lacunas entre amostras.
- A saída é silenciosa. Avanço dos relógios e dados de decodificação não comprovam imagem visível, fala ou sincronismo. Legendas da interface podem não aparecer no mpv. Registre separadamente o que observou e o que ficou sem medição. Não pontue [#4323](https://github.com/YgorPerez/filmes/issues/4323) só com esses sinais.

## Encerrar

Pare a reprodução e deixe o script terminar. Confirme a mensagem de porta fechada. Em falha, confira a porta e a identidade do processo de teste antes de qualquer intervenção. Nunca encerre por nome. Encerre só o acesso temporário do Finder. Publique apenas resultados sanitizados. Não envie logs brutos, URLs de mídia, histórico, binários ou perfis ao repositório. O guia local explica como recompilar sem substituir o Stremio instalado.
