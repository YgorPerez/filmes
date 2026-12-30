# Controle de reprodução no Windows em 29 e 30 de dezembro de 2026

A [triagem #5567](https://github.com/YgorPerez/filmes/issues/5567) encontrou seis reproduções com avanço de áudio e vídeo no Stremio Desktop. **Nenhum episódio teve par válido no Finder local.** A [observação anterior](https://github.com/YgorPerez/filmes/issues/5351) permanece separada. Não use esta amostra para escolher um player, pontuar #4323 ou concluir que houve menos de 6 s de espera.

## Condições

- Finder Web e servidor local em `5fb425240114969fb8824a904793c62fc8fa8cdc`, Chrome headless 159.0.8154.113, Node 24.19.0, conta da fixture. O Motor do Windows e os demais clientes ficam fora da referência Web.
- Stremio Desktop 5.0.31 oculto, WebView2 159.0.4402.78, kit Reteste sobre `89d76fff093b24fc0632e7f5f674782742103060`. Os 17 hashes conferiram antes do ensaio. SHA-256 do executável instrumentado `9eb5529c7137ab350385e179109ba65790d3d6aef354c05184baaccd0e2ccd9d` e do server.js `431c914f621ce945dfd5384232cb85705f27e53e7ad931c2e18a967dfcdae52b`. Versões remotas dos provedores desconhecidas.
- Mesmo PC Windows e conexão, sem modelar a internet. Provedores do perfil autorizado no Desktop, com indicação de cache na lista. Torrentio nas cinco escolhas em inglês. Cache real do provedor e do sistema operacional desconhecido. CPU chegou a 100%. A comparação sintética usa somente loopback, HTTP com intervalos e `no-store`.

## Episódios no Desktop

Recarreguei cada lista e escolhi uma opção de 1080p. A coluna de início vai da solicitação do clique até a segunda amostra consecutiva com avanço de posição, quadro estimado e PTS de áudio, com saída de vídeo configurada, taxa de áudio e faixa esperada selecionada. O kit consulta o mpv a cada 250 ms e usa saída de áudio nula. Todos os números abaixo medem decodificação. Fala, sincronismo, imagem na tela e texto PT-BR visível ficaram sem confirmação.

| Episódio na lista              | Conferência no player            | Faixa | Duração (s) | Início (ms) | Avanço / janela (s) | Legenda                                     |
| ------------------------------ | -------------------------------- | ----- | ----------: | ----------: | ------------------: | ------------------------------------------- |
| Black Clover S02E13, 183, 2026 | Final Declaration, retomada      | ja    |    1430,016 |       10360 |     10,135 / 10,099 | Sem texto amostrado                         |
| The Body S01E05                | Faking It, retomada              | eng   |    3459,167 |        7842 |     12,000 / 12,031 | PT-BR listada, texto com inglês selecionado |
| The Body S01E06                | Só série e duração, inconclusivo | en    |    3265,088 |        8986 |     10,833 / 10,843 | Sem texto na janela                         |
| Rick and Morty S01E03          | Anatomy Park                     | eng   |    1315,815 |       11637 |       8,383 / 8,423 | Sem texto amostrado                         |
| Rick and Morty S01E04          | M. Night Shaym-Aliens            | eng   |    1265,015 |        5005 |     14,932 / 14,965 | Sem texto amostrado                         |
| Rick and Morty S09E03          | Só série e duração, inconclusivo | eng   |    1355,296 |        3704 |     16,266 / 16,323 | Texto com inglês selecionado                |

A primeira amostra de E06 indicou russo na posição zero sem PTS, durante a inspeção silenciosa. Só contei a partir do inglês. A tentativa específica de ativar PT-BR em E05 não localizou a opção na interface. Houve 7134 ms até o avanço conjunto, 10,958 s de avanço em 11,461 s e 978 ms sem cobertura. A falta de PT-BR não interrompeu o ensaio. Nenhuma das seis janelas iniciais registrou pausa de cache ou intervalo acima de 500 ms. Todas terminaram por intervenção do teste. Nenhum cancelamento do usuário observado.

O primeiro acesso ao WebView2 japonês antecedeu a disponibilidade da porta. A nova tentativa funcionou. A porta demorou a fechar ao fim e foi verificada separadamente. A primeira sessão em inglês falhou na preparação do WebView2 antes do Play. A seguinte fechou a porta normalmente.

## Play natural no Finder Web publicado

No Windows, o Chrome headless 159.0.8154.113 registrou os tempos desde o clique em Play, sem intervenção na qualidade ou no idioma. A CPU chegou a 100% na leitura por intervalo. Os identificadores abaixo são dos builds publicados. Estas tentativas ficam separadas da referência local `5fb425240` e da versão integrada, que não foi medida aqui.

Avanço conjunto significa que a posição, a contagem de quadros e os bytes de áudio aumentaram no mesmo intervalo. Isso não comprova fala, movimento visível ou sincronismo. Uma legenda ativa indica um trecho PT-BR no instante amostrado. Um salto de posição invalida a medida de avanço.

### Primeira rodada (`my9kdurr`)

- **Black Clover S05E13, Final Declaration** — HTTP 200 → 404 e oferta de idioma aos 6570 ms. Sem quadro.
- **The Body S01E05** e **Rick and Morty S01E03** — HTTP 202 aos 773 ms e 1330 ms, respectivamente. A automação parou na oferta intermediária em ambos os casos. Resultados inconclusivos.
- **The Body S01E06** — primeiro quadro e avanço conjunto aos 25242 ms em 1080p. A posição avançou 10,188 s.
- **Rick and Morty S01E04** — primeiro quadro aos 6043 ms em 1080p, com legenda PT-BR ativa. Houve salto de posição.
- **Rick and Morty S09E03** — primeiro quadro aos 8929 ms e avanço conjunto aos 41273 ms em 2160p. A posição avançou 3,983 s antes do limite de 45 s.

### Novas tentativas

- **Final Declaration** (`my9kspop`) — HTTP 200 → 404 e oferta de idioma aos 12886 ms. Sem quadro nos 45025 ms observados.
- **Rick and Morty S01E03** (`my9kspop`) — oferta aos 730 ms, primeiro quadro aos 5757 ms e avanço conjunto aos 6076 ms em 1080p, com legenda PT-BR ativa. Houve salto de posição.
- **The Body S01E05** (build sem confirmação) — a automação esgotou o prazo procurando o botão antes do clique. Sem medida de Play.

Não houve confirmação de arquivo real idêntico entre os clientes. Os resultados não estabelecem causa nem permitem generalizar para outras reproduções.

## Arquivo real idêntico indisponível

**0 de 48 pares confirmados.** Por decisão do Dono em #5567 e #5572, essa indisponibilidade fica registrada separadamente do Play natural e dos controles sintéticos. Excluí The Body S01E06 e Rick and Morty S09E03 por identidade incerta. Não há registro do addon da retomada de Final Declaration nem confirmação de paridade de provedores.

O catálogo padrão da fixture não inclui as três séries. A cópia isolada descrita abaixo acrescenta os episódios, mas faltou uma fonte autorizada independente no Finder. Não transferi links, contas ou histórico entre os players. A documentação da fixture local descreve provedores simulados. Não encontrei nela um fluxo autorizado para provedores reais.

O desenho previa por episódio duas ordens (Finder primeiro e Desktop primeiro), nas condições fria e quente, para Play natural e confirmação manual. Isso dá 48 pares. Iniciar frio em processo novo e quente repetindo no mesmo processo. Registrar o cache do provedor separadamente. No manual, exigir o mesmo arquivo verificado e a mesma resolução fixa. No natural, não intervir na escolha. Registrar cada tentativa, inclusive falha e desistência, a partir do primeiro clique. Sem fonte ou identidade segura, deixar o par em aberto. As seleções manuais avulsas acima não preenchem essas células.

## Controle local de catálogo e disponibilidade

Conferi os IDs e a numeração no [arquivo de episódios do IMDb](https://datasets.imdbws.com/title.episode.tsv.gz) e os nomes e datas locais nas listas do TVmaze de [Black Clover](https://api.tvmaze.com/shows/31396/episodes), [The Body](https://api.tvmaze.com/shows/87480/episodes) e [Rick and Morty](https://api.tvmaze.com/shows/216/episodes). A [prévia do episódio 183](https://animecorner.me/black-clover-season-2-reveals-episode-13-finale-preview-confirms-december-26-broadcast-time-change/) confirma Final Declaration em 26/12/2026. O S02E13 da lista do Desktop corresponde ao S05E13 do Finder, `tt54016008`. O S02E13 do Finder é `tt10074932`, de 2018. Os demais códigos anteriores são preenchimento sem fonte para o motor contar até 183.

Star Quality e Rick Fu Hustle são os nomes esperados no catálogo. A identidade dos arquivos de The Body S01E06 e Rick and Morty S09E03 no Desktop continua inconclusiva. Uma faixa PT-BR listada não comprova uma fala legendada na tela.

Para repetir, use uma cópia instalada de cada versão, primeiro `5fb425240` e depois o SHA integrado. Na referência, sobreponha somente `frontend/e2e/playback-catalog.ts`, `frontend/e2e/playback-replay.ts` e `frontend/scripts/playback-catalog.test.ts` do ramo do Reteste. Rode na raiz de cada cópia, sem iniciar reprodução.

```sh
pnpm --filter frontend exec vp test run scripts/playback-catalog.test.ts
```

Para carregar o controle sobre um build local da mesma versão, em `frontend`, use `node --import ./e2e/playback-replay.ts .output/server/index.mjs`. A cada início o processo prepara uma cópia temporária com Hoje em 30/12/2026. Na Casa fictícia do Bruno, confira primeiro `/serie/tt7441658`, depois `/serie/tt8014982` e `/serie/tt2861424`. Só os seis casos oferecem os clipes locais de 48 e 96 linhas. O controle verifica catálogo e disponibilidade. Ele não mede escolha natural, qualidade real, diálogo, legendas ou equivalência de mídia. O MP4 pareado abaixo é outro ensaio.

## Mesmo arquivo sintético

FFmpeg 9.0.2 gerou 615 s de padrão móvel 1280×720 a 12 fps, H.264 e um único tom AAC de 440 Hz a 48 kHz. SHA-256 `21cac52b2d01803f445b2bde4bab520ff03a7f6b21877714ffcc5510b60112df`, reproduzido pelo gerador do repositório. Sem fala nem legendas. O Play do Finder resolve a fixture para esse arquivo fixo. O Desktop recebe a rota direta. Isso isola a reprodução e deixa descoberta e escolha automática fora da medida.

A medida comum é o avanço de posição em cerca de 10 s após comprovar atividade de vídeo e áudio. As latências de início têm marcos diferentes. No Finder vão do clique até pixels diferentes e tom. No Desktop vão da navegação até o avanço dos relógios. O Finder usa um Chrome novo por execução. No Desktop a segunda abertura reutiliza o processo. Antes de começar, a CPU ficou entre 3% e 11% por cinco leituras de 2 s. Uma amostra atingiu 100% na primeira janela do Desktop. A segunda ficou entre 5% e 32%.

| Ordem | Cliente | Início (ms) | Avanço / janela (s) | Evidência                    |
| ----- | ------- | ----------: | ------------------: | ---------------------------- |
| 1     | Finder  |        1284 |     10,000 / 10,004 | 120 quadros, sem waiting     |
| 2     | Desktop |        1055 |      9,917 / 10,028 | Sem pausa de cache ou lacuna |
| 3     | Desktop |         993 |     10,000 / 10,036 | Sem pausa de cache ou lacuna |
| 4     | Finder  |         734 |    10,000 / 10,0004 | 120 quadros, sem waiting     |

**Ensaio anterior sob contenção, inconclusivo.** O Desktop avançou 595,25 s em 600,081 s a 720p. Foram 2865 ms até a decodificação conjunta e 15189 ms sem cobertura confiável, apesar de zero pausa de cache amostrada. Houve build concorrente, CPU a 100% e cerca de 1,1 GB livres. Não há janela longa equivalente no Finder. Outros controles de preparação no mesmo MP4 deram 1682 e 1802 ms no Finder e 1305 e 1252 ms no Desktop quente. Não entram na tabela. Durante a preparação do e2e houve um timeout sem resolvedor da fixture e três leituras de tom inconclusivas com os clipes de desenvolvimento, antes da correção de CORS e da escolha do clipe de referência.

**Limite dos registros históricos.** O leitor anterior aceitava o fim pelo tempo decorrido mesmo com lacunas e podia deixar de contar relógios parados. O Web anterior observava eventos e os extremos da janela. Preservamos as tentativas acima, inclusive as falhas. Nenhuma comprova a meta de dez minutos ou um par frio ou quente equivalente. A revisão do leitor não recalcula essas observações nem altera #5351.

## Janelas sintéticas de 600 s em 30/12/2026

No Windows, usei o mesmo MP4 de 720p e o mesmo SHA-256 acima em todas as tentativas. Servi os bytes em loopback com suporte a intervalos e `no-store`. O cache do sistema é desconhecido. O Finder usou o cliente e o servidor `5fb425240`, com o benchmark, a entrada dele em `e2e/servers.ts` e o leitor de `7e956d811`. Acrescentei apenas a impressão de estatísticas das amostras do Web depois da janela. Chrome e WebView2 mantiveram as versões das condições iniciais. As duas saídas ficaram ocultas e silenciosas. Não medi o Motor nem o build integrado.

Cada linha começa quando há evidência conjunta. No Web, o início vai do clique até pixels diferentes e tom de 440 Hz. No Desktop, vai da navegação até a segunda amostra com posição, quadro e PTS de áudio avançando, faixa inglesa selecionada e saída configurada. O início tem marcos distintos. Compare o avanço de posição e a espera depois dele. Uma janela inconclusiva em qualquer lado impede validar o par.

| Bloco e cliente  | Início (ms) | Avanço / janela (s) | Quadros | Espera (ms) | Desconhecido (ms) |
| ---------------- | ----------: | ------------------: | ------: | ----------: | ----------------: |
| A Web frio       |        2505 |   600,200 / 600,201 |    7193 |         263 |                 0 |
| A Web quente     |        1493 |   600,200 / 600,192 |    7184 |        1036 |                 0 |
| A Desktop frio   |        1420 |   595,083 / 600,183 |    7141 |           0 |             15738 |
| A Desktop quente |        1162 |   600,083 / 600,135 |    7201 |           0 |               254 |
| B Desktop frio   |        1056 |   598,417 / 600,169 |    7181 |           0 |              8937 |
| B Desktop quente |        1089 |   598,333 / 600,014 |    7180 |           0 |              8574 |
| B Web frio       |        2562 |   600,092 / 600,092 |    7194 |           0 |                 0 |
| B Web quente     |         458 |   600,231 / 600,230 |    7188 |         519 |                 0 |

**Quatro janelas Web válidas e quatro Desktop inconclusivas.** Nenhum dos quatro pares permite concluir superioridade. No Web, os quadros descontam descartes. Na ordem da tabela, houve 1, 4, 0 e 2 intervalos com posição ou quadro repetido, sem evento `waiting`, perda do tom amostrado ou intervalo acima de 500 ms. A espera atribui o intervalo inteiro à parada. Isso não mede a duração exata de uma imagem congelada.

No Desktop, os quadros são estimados. O PTS avançou 595,145, 600,135, 598,529 e 598,362 s, respectivamente. Nenhuma amostra registrou pausa de cache ou repetição de posição, quadro ou PTS. As lacunas impedem descartar congelamentos. Em A frio, A quente, B frio e B quente houve, respectivamente, 12, 0, 8 e 8 intervalos acima de 500 ms, somando 11435, 0, 5661 e 5782 ms por tentativa. Outros 4303, 254, 3276 e 2792 ms excederam a tolerância de avanço dos relógios. Isso não identifica a causa do salto. Só A quente teve avanço acumulado consistente no Desktop.

A CPU é a mediana das leituras a cada 2 s nos dez segundos anteriores e durante a tentativa, do início da etapa Web ou da navegação Desktop até o fim. A memória livre mínima é da tentativa. Houve contenção e a carga variou entre clientes.

| Bloco e cliente  | CPU antes (%) | CPU durante (%) | Amostras a 100% | Mínimo livre (MiB) |
| ---------------- | ------------: | --------------: | --------------: | -----------------: |
| A Web frio       |           100 |             100 |         195/300 |               2013 |
| A Web quente     |           100 |             100 |         299/299 |               4770 |
| A Desktop frio   |           100 |              16 |         103/300 |               5653 |
| A Desktop quente |            10 |               9 |           5/300 |               5962 |
| B Desktop frio   |            15 |              17 |          43/301 |               4166 |
| B Desktop quente |            94 |              54 |          98/301 |               4198 |
| B Web frio       |           100 |              22 |          60/301 |                793 |
| B Web quente     |             4 |               7 |           0/300 |               1642 |

O pré-teste da fixture iniciou antes de carregar o registro do resolvedor, recebeu HTTP 502 `addon_unavailable` e expirou em 70 s. As duas execuções Playwright com o registro carregado e o MP4 passaram, cada uma com um worker e sem repetição automática. No bloco B, entre o fechamento do Desktop e a invocação do Web, houve uma pausa de 62 s que incluiu a cessão da reserva ao teste do Motor. A pausa ocorreu antes do Play. Conferi o hash de novo ao retomar. Nenhuma tentativa longa foi cancelada. O padrão não contém diálogo ou legendas e não comprova sincronismo ou apresentação na tela.

## Como repetir

Em uma lane instalada de `5fb425240`, sobreponha de `7e956d811` os arquivos `frontend/e2e/playback-benchmark.e2e.ts`, `frontend/e2e/servers.ts`, `frontend/scripts/playback-window.ts` e `frontend/scripts/playback-window.test.ts` antes de iniciar o Playwright. Para repetir sobre outro SHA, grave uma cópia nova dos resultados e refaça o build do e2e. Para testar sem o Desktop ou rede externa, rode na raiz em PowerShell.

```powershell
pnpm --filter frontend exec vp test run scripts/playback-window.test.ts
$env:E2E_SPECS='playback-benchmark.e2e.ts'
pnpm --filter frontend exec playwright test --project desktop --workers=1
```

O e2e curto de rotina usa `frontend/e2e/audio-tracks.mkv` e o login fictício do Bruno. Para o ensaio pareado, rode `node frontend/scripts/playback-pattern.ts` em um terminal oculto com FFmpeg no PATH. O processo serve apenas o padrão sintético em loopback por até uma hora. Anote a porta e o SHA-256. Em outro terminal, defina `$env:E2E_CONTROL_PORT` com essa porta e repita o e2e. Para 600 s no Finder use também `$env:E2E_CONTROL_LONG='1'` e remova a variável para voltar a 10 s.

### Reserva do Windows

Por decisão do Dono de 30/12/2026 (#5567 e #5573), testes e retestes do Finder × Stremio e do Motor no Windows dispensam nova autorização. Só mídia sintética pode usar janela em foco e som. Mantenha terminais ocultos, preserve o volume global e as configurações persistentes. Com idioma incerto, mantenha silêncio. Use apenas áudio original, respeite a qualidade manual e prossiga sem PT-BR se faltar.

Combine a reserva diretamente por `t3_thread_send` com quem mede na máquina. Antes de começar, confira se não há outra medição ou relay nas portas 5181 e 5182. Aguarde a devolução explícita da reserva se estiver ocupada. Nunca sobreponha medições. Ao ceder a vez, termine a tentativa, guarde o resultado, feche os clientes de teste, confira o fechamento das portas e avise a próxima thread. Registre a pausa entre clientes.

### Ordem dos controles no Windows

Use uma única cópia do MP4 por bloco e confira o hash nas repetições. Prefira carga estável e sinalize contenção quando ocorrer. Fixe os dois clientes, o build, a conexão, 720p, velocidade 1× e a faixa única em inglês. Anote a carga antes e durante cada tentativa. Registre o cache externo como desconhecido. Frio e quente descrevem apenas o processo do cliente.

1. No bloco A, execute o comando Playwright acima uma vez com a porta definida e sem retries. Ele abre um Chrome novo, executa `cold` e repete `warm` na mesma página, sessão e processo do navegador, recarregando a ficha. Depois abra um Desktop novo, faça a navegação abaixo, saia do player e repita a navegação no mesmo processo. Use novos limites de início e fim para cada tentativa.
2. Encerre os dois clientes de teste. No bloco B, execute primeiro o Desktop frio e quente, depois uma nova invocação do Playwright para o Finder frio e quente. Compare apenas a mesma condição dentro do mesmo bloco. Repita A e B separadamente para cada duração, sem misturar os controles com Play natural ou escolha manual de episódios.
3. Registre uma linha por tentativa com bloco, ordem, cliente, SHA ou versão, hash, duração, condição, início, resultado e motivo. Guarde inclusive erro antes do clique, cancelamento, prazo esgotado e falta de início. Um processo perdido encerra o bloco. Marque o restante como não executado e dê outro identificador à repetição. Uma falha no teste prevalece sobre qualquer resumo parcial. A ausência de um par válido mantém a comparação em aberto.

No Desktop, use o perfil de teste do kit para o controle, com idioma en. No WebView2 oculto, abra a rota do player com o endereço sintético `http://127.0.0.1:<porta>/control.mp4`. Para repetir a navegação programática, use o contexto Playwright do kit e a página de host web.stremio.com. O trecho abaixo recebe a página e a porta do gerador. A porta do kit é outra e deve permanecer privada.

```js
import { deflateSync } from 'node:zlib'
const url = 'http://127.0.0.1:' + port + '/control.mp4'
const stream = deflateSync(JSON.stringify({ url }), { level: 0 }).toString(
  'base64',
)
const intent = await page.evaluate(
  (hash) => {
    const at = Date.now()
    location.hash = hash
    return at
  },
  '/player/' + encodeURIComponent(stream),
)
```

Depois da janela, volte à tela inicial, anote o fim em ms Unix e aguarde a limpeza do kit. Com o arquivo encerrado, passe pelo stdin apenas a execução local. Os limites separam tentativas. Troque en por ja para o japonês e omita short para a janela de 600 s.

```powershell
Get-Content -LiteralPath $metrics | node frontend/scripts/playback-window.ts en $intent $stop short
```

O resumo termina na primeira amostra que alcança a janela. O avanço e o tempo decorrido incluem essa amostra. A espera e a perda de cobertura terminam no limite solicitado. O leitor conta como espera o intervalo seguinte à indicação de cache e os intervalos com posição, quadro ou PTS parado. No Web usa quadros descontados os descartes, posição e a duração de `waiting` até `playing`, sem contar duas vezes a mesma parada. A cada 250 ms verifica o tom fora da espera. O teste de pixels e tom comprova o início no Finder. No Desktop o PTS só comprova atividade do decodificador e `cue` indica texto de qualquer idioma no mpv.

Uma lacuna acima de 500 ms, uma pausa manual, uma busca detectada, perda de evidência ou fim antecipado impede `complete`. A 1×, o leitor admite até 150 ms além do intervalo para o avanço de cada relógio e 500 ms de diferença acumulada depois de considerar as paradas. Saltos menores podem escapar à amostragem. Só uma janela completa de 600 s com altura constante pode dar `pass`. Exige menos de 6000 ms de espera e perda inferior a 6 s nos relógios medidos. Espera de 6000 ms ou mais em janela válida dá `fail`. Os demais casos, inclusive o controle curto e a falta de início, são inconclusivos para a meta. Confira separadamente a altura esperada, o hash e as condições do par. Guarde os perfis, as credenciais, os links de depuração e as amostras brutas fora do repositório.
