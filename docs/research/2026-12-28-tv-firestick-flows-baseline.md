# Finder na TV: nove fluxos no Fire Stick ([#4424](https://github.com/YgorPerez/filmes/issues/4424), [#4429](https://github.com/YgorPerez/filmes/issues/4429), [#4432](https://github.com/YgorPerez/filmes/issues/4432), [#4435](https://github.com/YgorPerez/filmes/issues/4435), [#4438](https://github.com/YgorPerez/filmes/issues/4438), [#4441](https://github.com/YgorPerez/filmes/issues/4441), [#4444](https://github.com/YgorPerez/filmes/issues/4444), [#4447](https://github.com/YgorPerez/filmes/issues/4447), [#4450](https://github.com/YgorPerez/filmes/issues/4450))

Este documento só mede. Nada do Finder mudou. **Nenhum dos nove fluxos cumpre a meta inteira.** Mover o foco dentro de uma tela já pronta fica perto dos 100 ms ou dentro deles. Abrir uma tela, ou voltar dela, leva de 2 a 3 segundos em quase todo fluxo, com um trecho de 0,8 a 1,5 segundo sem nenhum quadro novo na mediana.

O player ([#4444](https://github.com/YgorPerez/filmes/issues/4444)) foi medido depois dos outros, com um APK diferente. A seção dele diz a diferença.

## O que foi medido

Aparelho: Fire Stick AFTSS, 922 MB de RAM, Fire OS 7.7.1.8 (Android 9), 1920 × 1080 a 59,94 Hz, na rede Wi-Fi da casa. App: `cloud.temestudo.finder.debug`, versionCode 1144 (`1.2.0-beta.61`), SHA-256 do APK `ae2e54132aad602642fb938559a7cac7bec7d2324ec9b8f575e1d195838be066`, gerado com `-PfinderNoEngine` e sem atualização pelo ar. A compilação é a da instalação (`speed-profile`). O app já estava logado, com o cache de uso normal e uma Casa real. Coleta em 28/12/2026, das 02h03 às 03h28.

**Amostras.** A abertura tem 10 repetições por entrada. Nos outros fluxos, cada execução parte do app fechado e repete os comandos de uma rota fixa, de 1 a 8 execuções. Alguns comandos ficaram com menos de 10 amostras, e a tabela diz quantas. Neles o p95 é o pior caso. Dentro das execuções usadas, nenhuma amostra saiu da conta.

**Correção de 30/12:** nas tabelas dos fluxos, a resposta de uma página que abre inclui o tempo que a barra de rolagem leva para sumir. Veja [a releitura](#a-barra-de-rolagem-contava-como-página-abrindo-4877-3012).

**Início do tempo:** a tecla descer. Ao abrir o app, é o `am start`. Numa rajada de setas, é a última tecla.

**Resposta certa:** a região da tela que o comando muda já está como fica no fim, e a tela do fim é a pretendida. Numa página que abre, isso é a página pronta, e não o primeiro sinal dela. Por isso a tabela traz também a **primeira mudança**, que é qualquer mudança na região e serve de referência para o sinal de que a tecla chegou.

**Meta:** cumprida com 95% das respostas em até 100 ms, parcial com alguma dentro, aberta com nenhuma.

**Ambíguas:** respostas até um quadro (17 ms) depois dos 100 ms. O gravador perde quadros, e a resposta pode ter saído no quadro anterior. Contam como atrasadas.

**Custo de quadro:** é um proxy. Vai do começo do quadro na thread de UI até o fim na RenderThread, pelo `gfxinfo framestats`, e inclui esperas. Não separa JavaScript, CPU e GPU. Ele não prova as metas de 165 FPS de média e 60 FPS no 1% mais lento, que ficam **sem verificação**. Nenhum fluxo chega ao orçamento do proxy.

### Relógios e o custo de gravar

O método é o do [#4407](2026-12-27-tv-keydown-baseline.md): o apertador anota a hora de cada tecla, o overlay do `screenrecord --bugreport` dá a hora de cada quadro e o SurfaceFlinger dá a apresentação. Em nenhuma execução um overlay ficou a mais de 0,6 ms da mediana. O #4407 mediu que gravar atrasa a primeira apresentação em uns 16 ms e que 24% das apresentações não viram quadro gravado. Os números daqui herdam esse atraso. O rádio do controle e o painel ficam de fora.

O adb faz a coleta porque o `agent-device` não dá a hora de cada tecla nem repete a tecla segurada.

### O espelho de tela

As primeiras execuções tinham um espelho de tela (`scrcpy`, 1280 px, 60 fps) ligado no Stick, aberto antes desta coleta. Ele deixou quase tudo mais lento, e **só as execuções sem ele entram nas tabelas dos fluxos**. Cada execução nova confere que não há espelho antes e depois.

A resposta mediana nos dois casos, com o menor e o maior valor entre as medianas de cada execução, em ms:

| Fluxo    | Comando                                     | Com espelho                 | Sem espelho                 |
| -------- | ------------------------------------------- | --------------------------- | --------------------------- |
| Abertura | abrir o app fechado até o seletor de perfis | 7.256 (n=10; 6.243 a 7.663) | 5.931 (n=10; 5.605 a 6.277) |
| Abertura | primeira seta no seletor                    | 172 (n=10; 142 a 183)       | 133 (n=10; 102 a 146)       |
| Abertura | primeiro comando no Início (abrir o menu)   | 853 (n=10; 740 a 1.028)     | 610 (n=10; 510 a 746)       |
| Abertura | voltar ao app até o Início                  | 7.088 (n=10; 2.608 a 9.072) | 3.616 (n=10; 3.140 a 3.778) |
| Abertura | primeiro comando depois de voltar           | 1.679 (n=10; 1.114 a 2.085) | 1.103 (n=10; 780 a 1.333)   |
| Menu     | abrir o menu                                | 149 (n=18; 134 a 174)       | 145 (n=18; 137 a 159)       |
| Menu     | andar no menu                               | 130 (n=45; 122 a 140)       | 107 (n=45; 105 a 115)       |
| Menu     | abrir uma página                            | 2.291 (n=15; 2.259 a 2.324) | 2.369 (n=15; 2.340 a 2.455) |
| Busca    | andar no teclado                            | 106 (n=115; 103 a 108)      | 83 (n=115; 75 a 86)         |
| Busca    | digitar uma letra                           | 385 (n=24; 293 a 456)       | 289 (n=24; 280 a 356)       |
| Filme    | abrir um filme                              | 2.521 (n=12; 2.288 a 3.308) | 2.244 (n=12; 2.161 a 2.280) |
| Filme    | ir a outra aba                              | 2.010 (n=16; 1.106 a 3.413) | 565 (n=16; 446 a 606)       |
| Filme    | abrir a aba                                 | 3.599 (n=16; 1.870 a 3.599) | 1.275 (n=16; 1.157 a 1.449) |
| Listas   | andar na fileira                            | 130 (n=18; 125 a 130)       | 111 (n=18; 109 a 111)       |
| Listas   | descer uma fileira                          | 928 (n=15; 922 a 939)       | 889 (n=15; 889 a 892)       |
| Ajustes  | andar nos ajustes                           | 65 (n=30; 60 a 72)          | 48 (n=30; 45 a 50)          |
| Ajustes  | escolher a qualidade                        | 174 (n=24; 163 a 181)       | 142 (n=24; 137 a 146)       |
| Sessões  | andar em Sessões                            | 82 (n=8; 82 a 82)           | 78 (n=24; 72 a 78)          |
| Sessões  | abrir a lista das que faltam contar         | 298 (n=3; 298 a 298)        | 309 (n=9; 292 a 319)        |
| Perfil   | andar no seletor                            | 72 (n=6; 72 a 72)           | 59 (n=18; 45 a 61)          |
| Perfil   | abrir a troca de perfil                     | 1.808 (n=3; 1.808 a 1.808)  | 1.790 (n=9; 1.780 a 1.803)  |

As duas séries foram gravadas uma depois da outra, não alternadas. Parte da diferença pode ser de outra coisa que mudou no meio. A parte da CPU que o espelho usava durante uma execução é desconhecida. Uma execução da busca pegou o fim do espelho no meio e ficou fora das duas séries. Uma de Sessões ficou sem vídeo e também saiu.

O mesmo espelho provavelmente estava ligado nas medidas do #4407 e do #4409. O [#4823](https://github.com/YgorPerez/filmes/issues/4823) as repete.

## Como repetir

1. Confira que não há espelho: `adb shell "ps -A -o ARGS | grep scrcpy.Server"` não pode achar nenhum além do próprio `grep`.
2. `node packages/finder/tv-latency-run.ts screen-record <rota> <pasta>` grava uma execução. As rotas estão em `packages/finder/tv-routes.ts`.
3. `screen-analyze <pasta>` julga cada comando e desenha as telas de antes, da resposta e do fim, para conferir a olho.
4. `screen-report <pasta>...` junta as execuções numa tabela.

As gravações mostram uma Casa real e ficam só neste PC, fora do repositório. As telas do fim foram conferidas: por comparação automática entre as execuções de cada rota, e a olho numa execução por rota e onde duas diferiam.

## Abertura e primeiro comando ([#4424](https://github.com/YgorPerez/filmes/issues/4424))

**O app leva 5,9 s para mostrar o seletor de perfis, e o primeiro comando no Início leva 610 ms.** A segunda seta no seletor já responde em 47 ms. O que falta está em [#4874](https://github.com/YgorPerez/filmes/issues/4874).

Cada execução faz dois ciclos: abre o app fechado, anda no seletor, entra no perfil, abre o menu, sai para a tela do Fire TV, espera 8 s e volta.

| Comando                                     | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ------------------------------------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| abrir o app fechado até o seletor de perfis |       10 |      0 | 0 (0%)     |        0 | 327 / 884                   | 5.931 / 7.285 / 7.285      | 1.636 / 2.680                      | aberta   |
| primeira seta no seletor                    |       10 |      0 | 0 (0%)     |        2 | 99 / 209                    | 133 / 259 / 259            | 99 / 209                           | aberta   |
| segunda seta no seletor                     |       10 |      0 | 10 (100%)  |        0 | 47 / 75                     | 47 / 75 / 75               | 47 / 75                            | cumprida |
| OK no perfil até o Início                   |       10 |      0 | 0 (0%)     |        0 | 544 / 764                   | 2.893 / 3.248 / 3.248      | 834 / 968                          | aberta   |
| primeiro comando no Início (abrir o menu)   |       10 |      0 | 0 (0%)     |        0 | 279 / 413                   | 610 / 813 / 813            | 184 / 434                          | aberta   |
| voltar ao app até o Início                  |       10 |      0 | 0 (0%)     |        0 | 1.668 / 1.856               | 3.616 / 7.782 / 7.782      | 2.868 / 5.446                      | aberta   |
| primeiro comando depois de voltar           |       10 |      0 | 0 (0%)     |        0 | 518 / 1.688                 | 1.103 / 1.912 / 1.912      | 433 / 1.401                        | aberta   |

Custo de quadro (proxy): 1.963 quadros, média de 73,4 ms contra 6,06; os 20 mais lentos, média de 1.082,4 ms contra 16,67.

- **Voltar não é rápido.** São 3,6 s até o Início, com até 5,4 s sem um quadro, e o primeiro comando depois custa 1,1 s. O pior caso, 7,8 s, demorou mais que o pior caso da abertura.
- **Comandos perdidos ou repetidos:** nenhum. Cada seta andou um item.

## Menu e páginas ([#4429](https://github.com/YgorPerez/filmes/issues/4429))

**Um passo no menu leva 107 ms na mediana, e só 20% ficam na meta. Abrir uma página leva 2,4 s.** Três setas rápidas com volta terminam sempre no item certo, em 72 ms. O que falta está em [#4875](https://github.com/YgorPerez/filmes/issues/4875).

| Comando                  | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| abrir o menu             |       18 |      0 | 0 (0%)     |        2 | 61 / 294                    | 145 / 790 / 790            | 67 / 484                           | aberta   |
| andar no menu            |       45 |      0 | 9 (20%)    |       27 | 57 / 94                     | 107 / 145 / 434            | 63 / 284                           | parcial  |
| abrir uma página         |       15 |      0 | 0 (0%)     |        0 | 390 / 901                   | 2.369 / 2.619 / 2.619      | 934 / 1.335                        | aberta   |
| três setas, com volta    |        9 |      0 | 9 (100%)   |        0 | 47 / 55                     | 72 / 80 / 80               | 100 / 117                          | cumprida |
| mudar de destino no meio |        3 |      0 | 0 (0%)     |        0 | 258 / 270                   | 1.698 / 1.775 / 1.775      | 918 / 984                          | aberta   |
| voltar                   |        3 |      0 | 0 (0%)     |        0 | 953 / 958                   | 2.426 / 2.455 / 2.455      | 953 / 958                          | aberta   |

Custo de quadro (proxy): 1.082 quadros, média de 41,8 ms contra 6,06; os 11 mais lentos, média de 488,3 ms contra 16,67.

Mudar de destino enquanto a página abre, em execuções próprias:

| Comando                  | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta   |
| ------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------ |
| mudar de destino no meio |        9 |      1 | 0 (0%)     |        0 | 398 / —                     | 1.875 / — / —              | 868 / —                            | aberta |
| voltar                   |        9 |      0 | 0 (0%)     |        0 | 940 / 1.251                 | 2.441 / 2.514 / 2.514      | 962 / 1.573                        | aberta |

Custo de quadro (proxy): 721 quadros, média de 43,2 ms contra 6,06; os 8 mais lentos, média de 461,1 ms contra 16,67.

Com as animações do sistema desligadas, uma execução:

| Comando                  | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| abrir o menu             |        6 |      0 | 0 (0%)     |        0 | 66 / 152                    | 133 / 219 / 219            | 66 / 152                           | aberta   |
| andar no menu            |       15 |      0 | 4 (27%)    |        9 | 56 / 88                     | 105 / 122 / 122            | 58 / 88                            | parcial  |
| abrir uma página         |        5 |      0 | 0 (0%)     |        0 | 398 / 557                   | 2.124 / 2.343 / 2.343      | 1.168 / 1.401                      | aberta   |
| três setas, com volta    |        3 |      0 | 3 (100%)   |        0 | 46 / 47                     | 72 / 80 / 80               | 117 / 117                          | cumprida |
| mudar de destino no meio |        1 |      0 | 0 (0%)     |        0 | 235 / 235                   | 1.103 / 1.103 / 1.103      | 867 / 867                          | aberta   |
| voltar                   |        1 |      0 | 0 (0%)     |        0 | 934 / 934                   | 2.436 / 2.436 / 2.436      | 1.218 / 1.218                      | aberta   |

Custo de quadro (proxy): 229 quadros, média de 35,7 ms contra 6,06; os 3 mais lentos, média de 471,5 ms contra 16,67.

- **Mudar de destino.** Explorar e logo Para ver: Para ver ganhou nas 12 tentativas válidas, e Voltar devolveu Explorar. A falha da tabela é um caso inválido, porque o app ainda estava com a tela preta quando as teclas chegaram.
- **Defeito visto: o menu e a página discordam.** Numa ida e volta rápida entre Explorar e Início, Explorar ficou aceso no menu com o Início na tela, em dois casos, e o Voltar seguinte não fez nada. Num terceiro, o último OK caiu no primeiro cartão do Início e começou a tocar. Esses casos vêm de duas execuções com o espelho ligado, descartadas da medida.
- **Movimento reduzido.** O passo no menu quase não muda: 105 ms contra 107.

## Busca ([#4432](https://github.com/YgorPerez/filmes/issues/4432))

**Uma letra digitada aparece em 289 ms, e os resultados dela assentam em 635 ms na mediana (1.297 no p95).** Andar no teclado fica perto da meta: 90% em até 100 ms. O que falta está em [#4876](https://github.com/YgorPerez/filmes/issues/4876).

A rota digita, apaga e limpa uma busca, passa por uma busca sem resultado, abre um título e volta.

| Comando           | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ----------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| andar no teclado  |      115 |      0 | 104 (90%)  |        6 | 55 / 72                     | 83 / 117 / 192             | 55 / 175                           | parcial  |
| digitar uma letra |       24 |      0 | 0 (0%)     |        0 | 289 / 413                   | 289 / 413 / 427            | 217 / 350                          | aberta   |
| apagar            |       18 |      0 | 0 (0%)     |        0 | 443 / —                     | 385 / 824 / 824            | 300 / 751                          | aberta   |
| limpar            |        8 |      0 | 0 (0%)     |        0 | 848 / 917                   | 848 / 917 / 917            | 801 / 834                          | aberta   |
| ir aos resultados |       12 |      0 | 12 (100%)  |        0 | 70 / 86                     | 70 / 86 / 86               | 70 / 86                            | cumprida |
| abrir um título   |       12 |      0 | 0 (0%)     |        0 | 99 / 119                    | 2.132 / 2.831 / 2.831      | 751 / 901                          | aberta   |
| voltar            |       12 |      0 | 0 (0%)     |        0 | 1.850 / 2.172               | 3.002 / 3.217 / 3.217      | 1.301 / 1.869                      | aberta   |

Custo de quadro (proxy): 1.586 quadros, média de 40,4 ms contra 6,06; os 16 mais lentos, média de 587,3 ms contra 16,67.

Letras digitadas a cada 150 ms:

| Comando                                | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta   |
| -------------------------------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------ |
| letras a cada 150 ms, depois da última |       12 |      0 | 0 (0%)     |        0 | 297 / 723                   | 275 / 609 / 609            | 167 / 400                          | aberta |

Custo de quadro (proxy): 132 quadros, média de 29,9 ms contra 6,06; os 2 mais lentos, média de 137,2 ms contra 16,67.

- **Resultado atrasado não ganha.** Depois de cada rajada, a lista final era a da busca inteira.
- **O título aberto era o da linha em foco**, e Voltar devolveu o foco a ela.
- **A espera de rede não foi separada.** A tela só mostra quando os resultados chegam.
- Em 3 das vezes que ela apagou, a primeira mudança não foi achada, porque a tecla só mudou o campo e a lista já era a do fim.

### Trabalho das teclas a cada edição (#4876, 29/12)

No [Stremio #1658](https://github.com/Stremio/stremio-web/pull/1658), mudar a seleção redesenhava todos os cartões. Em Buscar, cada consulta recriava os comandos das 41 teclas fixas. Separar as fileiras do campo e ler o campo da última atualização concluída ao apertar a tecla permite ao compilador do React reaproveitar as fileiras. As sugestões e os pôsteres continuam acompanhando a busca. O atalho do #5201 para pular a espera pelos títulos locais não deu ganho repetível no aparelho e ficou de fora.

Em duas rodadas alternadas de base e candidata, cada uma com dez sequências de primeira letra, segunda letra, Apagar e Limpar por versão, cada edição passou de 41 renderizações das teclas fixas para zero. A montagem continuou com 41. A prova usou o componente da TV compilado pelo Expo em produção, com catálogo sintético e as primitivas nativas simuladas no DOM. Contou chamadas de renderização de `Pressable` ao atualizar juntos a consulta e os resultados, sem rede. Uma mudança no compilador pode exigir repetir a contagem.

**Duas teclas antes da atualização do React.** Na base e na primeira candidata, dois OK em A deixavam só A, e dois Apagar a partir de AA também deixavam A. Os dois comandos partiam do mesmo texto. A versão corrigida guarda o texto entre comandos e o substitui quando chega uma nova consulta. No mesmo lote, os dois OK produziram A e AA, e os dois Apagar produziram A e o campo vazio. Buscar usou o texto final. A história da TV conferiu ainda Limpar entre letras e a troca pelo controle do celular. Repetimos as duas rodadas alternadas com a correção e a contagem continuou em 41 contra zero. A prova reproduz o lote no React, sem medir a frequência dele no controle físico.

**Buscar logo após escolher uma sugestão.** Com a tela e as operações de Explorar e um cliente sintético, escolher um nome e confirmar no mesmo lote disparava duas leituras. A segunda, só pelo texto, substituía a busca por pessoa. Agora sai uma única leitura com o filtro. Apagar uma letra no mesmo lote ou depois da atualização volta a buscar pelo texto. Mesmo entregando as respostas em ordem inversa, prevaleceu o resultado da edição. As duas rodadas alternadas mantiveram a contagem de 41 contra zero.

**Voltar ao pôster (#3969).** Na TCL física, o pedido 262 com 82f3d4380 manteve a consulta, o filtro por pessoa e o único resultado. O foco ficou em A, inclusive na segunda observação. O teste parou ali, antes de Apagar e Limpar. O APK sintético chamava duas vezes o comando de letra em um OK. Sem essa adaptação, a prova local com React Activity, Button e useLanding também pediu foco para A nas duas voltas ao segundo pôster, tanto em f045ec9c0 quanto em 82f3d4380.

A página que a TV guarda conserva a tecla inicial e só escolhia o pôster ao montar. Ao reaparecer, os efeitos de foco rodam de novo. Agora a busca retira a preferência da tecla ao voltar ao resultado e pede o pôster selecionado quando esses efeitos recomeçam. A história que perdia o foco passou nas duas voltas ao mesmo pôster. Falta conferir no aparelho com comandos individuais. A comparação física 253 continua com 82f3d4380, anterior a essa correção.

**Quando a primeira solicitação de foco se perde.** No teste com TvShell, descartamos a primeira solicitação ao pôster em cada retorno. Com o registro de foco separado da busca em 4e48a6793, a recuperação do shell não reencontrou o pôster. A busca agora usa o registro do shell e o atualiza ao mover o foco entre os resultados e as teclas. A história começa em A, usa Tab para navegar e Enter para confirmar, conta uma abertura por confirmação e recupera o segundo pôster nas duas voltas. Uma nova tentativa depois de navegar para o primeiro ou limpar a consulta respeitou o foco atual. A prova no navegador não mede a entrega do OK físico.

**Resultados que chegam durante a volta.** Em 43810f953, o teste com TvShell perdeu o foco ao trocar a ordem da grade após descartar o primeiro pedido. Quando o primeiro título da linha muda, o React recria a linha e o registro antigo aponta para um pôster desmontado. Agora a preferência acompanha o identificador até chegar o foco. Se o título sai, a busca usa o primeiro resultado restante. Se a grade esvazia, volta à tecla A. A história entrega a resposta em uma microtarefa, confere o título aberto e conta uma abertura por Enter em quatro voltas. Uma tentativa tardia respeitou a navegação seguinte e o foco em Limpar. O teste simula as respostas e usa Tab e Enter no navegador. O pedido 285 usa a revisão anterior.

O Fire Stick estava indisponível. Faltam medir o tempo até o texto e os pôsteres, separar a rede do desenho e conferir foco, OK e rajadas no aparelho. As metas da tabela continuam abertas onde já estavam.

**Adendo de 30/12 (#4876).** A tabela acima continua sendo a medição do AFTSS. Os pedidos 286, 306, 353 e 366 usaram outro aparelho, o AFTMM físico, e dados sintéticos locais. Em 129b31e09, os efeitos de layout do campo e dos resultados em JavaScript chegaram antes do que em f045ec9c0 nos dois pares de digitação, Apagar e Limpar. Das 12 rajadas do pedido 366, oito respeitaram a faixa de 135 a 165 ms em todos os intervalos. Só três das seis comparações tinham cadência válida nas duas versões. Nenhuma dessas provas mede o tempo da tecla até a exibição ou a espera de rede. Ao voltar do título, a candidata recuperou o primeiro pôster cinco vezes. A base parou no primeiro retorno com foco em A, sem par válido para comparar tempos.

Na revisão seguinte, editar e confirmar no mesmo lote em 129b31e09 iniciou duas leituras da mesma consulta. Uma falha na segunda substituiu o sucesso da primeira. A busca ao vivo agora reconhece a leitura já iniciada até a atualização do campo. Abrir o título pelo menu do cartão passou a guardar o mesmo destino de retorno que abrir pelo pôster. São correções posteriores aos ensaios acima. Na simulação, forçar outra reordenação depois de estabilizar o foco ainda pode desmontar a linha e perder o foco. Não encontramos uma segunda resposta automática para a mesma busca ao vivo concluída.

## Páginas de título e abas ([#4435](https://github.com/YgorPerez/filmes/issues/4435))

**Ir de uma aba a outra leva 565 ms, e abrir a aba, 1,3 s (1.523 ms até a seção inteira ficar parada).** Abrir um filme leva 2,2 s, e voltar dele chega a 4,6 s. O que falta está em [#4877](https://github.com/YgorPerez/filmes/issues/4877).

A rota abre dois filmes e uma série, anda pelos botões, passa por Sobre, Elenco e Parecidos e volta à lista.

| Comando                        | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta    |
| ------------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------- |
| abrir um filme                 |       12 |      0 | 0 (0%)     |        0 | 325 / 464                   | 2.244 / 3.229 / 3.229      | 767 / 1.168                        | aberta  |
| voltar                         |       24 |      0 | 0 (0%)     |        0 | 955 / 2.270                 | 2.503 / 3.516 / 4.647      | 955 / 1.768                        | aberta  |
| andar nos botões               |       32 |      0 | 12 (38%)   |        0 | 97 / 1.496                  | 293 / 1.763 / 2.294        | 117 / 1.101                        | parcial |
| ir a outra aba                 |       16 |      0 | 0 (0%)     |        0 | 565 / 904                   | 565 / 904 / 904            | 153 / 400                          | aberta  |
| abrir a aba                    |       16 |      0 | 0 (0%)     |        0 | 482 / 1.922                 | 1.275 / 2.079 / 2.079      | 284 / 634                          | aberta  |
| três setas nas abas, com volta |        4 |      0 | 0 (0%)     |        0 | 317 / 413                   | 295 / 506 / 506            | 83 / 133                           | aberta  |
| abrir uma série                |       12 |      0 | 0 (0%)     |        0 | 320 / 407                   | 2.022 / 2.251 / 2.251      | 817 / 918                          | aberta  |

Custo de quadro (proxy): 4.737 quadros, média de 83,1 ms contra 6,06; os 48 mais lentos, média de 564,1 ms contra 16,67.

- **Filme é bem pior que série.** Na série, andar nos botões leva 67 ms na mediana, com 12 de 16 na meta e p95 de 873. No filme são 630 ms e nenhum na meta. A página do filme começa um trailer sozinha.
- **O app parou de responder uma vez** (ANR, "Input dispatching timed out") na página de um filme, numa execução de ensaio com o espelho ligado. O decodificador de vídeo usava 77% de um núcleo e o app, 54%; a thread principal estava no WebView. Sem o espelho não se repetiu.
- **Com o espelho, cinco comandos nas abas só foram respondidos depois da tecla seguinte.** Sem ele, nenhum.
- **A imagem não foi medida à parte** do resto da página.
- As Notas dela não mudaram: a rota passa pelas estrelas sem apertar OK.

### A última página guardada para o Voltar (#4877)

A TV montava de novo a página a cada Voltar. Agora guarda a última, escondida, e o Voltar a mostra. Medido em 29 de dezembro no mesmo Fire Stick, num app à parte com dados inventados, com duas gravações de cada versão (antes, depois, depois, antes). Em ms desde a tecla:

| Voltar                                        | Amostras de cada | Antes, p50 / pior | Depois, p50 / pior |
| --------------------------------------------- | ---------------: | ----------------- | ------------------ |
| de um filme ao Explorar, primeiro quadro novo |               14 | 997 / 1.054       | 475 / 571          |
| de um filme ao Explorar, tela pronta          |               14 | 2.522 / 2.575     | 2.139 / 2.173      |
| de um filme ao Início, primeiro quadro novo   |                2 | 484 / 489         | 448 / 465          |

O JavaScript do Voltar ao Explorar cai de 732 para 374 ms (n=4, numa gravação com o profiler). Nas 36 voltas ao Explorar, 18 de cada versão, o foco parou no pôster certo. Abrir um filme leva o mesmo tempo.

Nas duas versões passa 1,3 s sem quadro novo antes da última mudança da tela, e nesse intervalo não roda JavaScript. Essa última mudança é a barra de rolagem, como mostra a seção seguinte.

### A barra de rolagem contava como página abrindo (#4877, 30/12)

**Um filme abre em 0,54 s, e não em 2,0 s.** O julgamento esperava a barra de rolagem da borda direita sumir. O Android 9 mostra essa barra quando a página aparece, espera 1,2 s e a apaga em uns 0,25 s ([View.java](https://android.googlesource.com/platform/frameworks/base/+/android-9.0.0_r61/core/java/android/view/View.java), `initialAwakenScrollBars`). O app é o mesmo. Só a leitura mudou.

O pedido 525 do `devq` releu as dez gravações de 29/12, todas com dados inventados, com e sem as quatro colunas da direita (de 480). Em 138 das 148 transições a página fica pronta antes sem essas colunas, e no meio do intervalo só as colunas 478 e 479 ainda diferem do fim. Em ms desde a tecla, p50 / pior, com a versão que guarda a última página:

| Comando                | Amostras | Com a barra   | Sem a barra   |
| ---------------------- | -------: | ------------- | ------------- |
| abrir um filme         |       20 | 2.009 / 2.036 | 537 / 601     |
| abrir o mesmo, de novo |       12 | 1.999 / 2.023 | 489 / 552     |
| voltar ao Explorar     |       20 | 2.137 / 2.175 | 609 / 684     |
| abrir, do Início       |        5 | 2.108 / 2.132 | 647 / 698     |
| voltar ao Início       |        5 | 2.083 / 2.098 | 2.100 / 2.115 |

- **Voltar ao Início leva 0,54 s, e não 2,1 s.** A causa é a mesma barra noutro lugar: a página do Início acaba 28 dp antes da borda, e a barra dela fica nas colunas 464 e 465. A última linha da tabela ainda a tem na conta. O pedido 558 do `devq` (31/12) releu as dez voltas das duas versões sem as colunas 463 a 466: de 2.100 / 2.132 para 539 / 582 ms, com ganho de 1,5 s ou mais nas dez. No meio do intervalo só as colunas 464 e 465 ainda diferem do fim.
- **O juiz agora deixa as duas barras fora.** A da borda sai de `screen`, `page`, `home`, `results` e `section`; a do Início, de `screen`, `page` e `home`.
- **As tabelas dos nove fluxos ainda têm a barra na conta.** Os tempos de abrir, voltar e chegar ao Início são altos demais, em até 1,5 s onde a barra foi a última a mudar. As gravações delas têm dados reais, e os nove fluxos precisam ser gravados de novo. "Primeira mudança" não muda.
- **Na abertura do app a barra explica só uma parte.** O pedido 558 releu as gravações de 28/12 e devolveu só números. Entram nelas também as de validação e com espelho, então estes tempos não substituem a tabela de [#4874](https://github.com/YgorPerez/filmes/issues/4874). Medianas com e sem a barra: OK no perfil, 3.009 e 2.632 ms (n=7); voltar ao app, 4.443 e 3.918 ms (n=21); abrir o app, 5.384 ms nos dois casos (n=23).
- A meta de 100 ms continua aberta em todos esses comandos.

Os dados inventados não têm pôsteres. A memória no fim da rota ficou entre 163 e 176 MB depois e entre 165 e 168 MB antes, mas o custo de guardar uma página com pôsteres de verdade não foi medido.

## Listas e rolagem longa ([#4438](https://github.com/YgorPerez/filmes/issues/4438))

**Andar na fileira leva 111 ms, logo acima da meta. Trocar de fileira dá sinal em uns 55 ms, mas a lista só para de rolar 0,9 s depois da tecla.** O que falta está em [#4878](https://github.com/YgorPerez/filmes/issues/4878).

A lista é a de Explorar, com 5 fileiras por página e "Mais resultados" no fim.

| Comando                               | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta    |
| ------------------------------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------- |
| andar na fileira                      |       18 |      0 | 2 (11%)    |        8 | 77 / 95                     | 111 / 129 / 129            | 77 / 95                            | parcial |
| descer uma fileira                    |       15 |      0 | 0 (0%)     |        0 | 58 / 113                    | 889 / 900 / 900            | 367 / 384                          | aberta  |
| subir uma fileira                     |       15 |      0 | 3 (20%)    |        0 | 54 / 63                     | 885 / 956 / 956            | 367 / 384                          | parcial |
| setas a cada 150 ms, depois da última |        6 |      0 | 0 (0%)     |        0 | 63 / 132                    | 630 / 655 / 655            | 367 / 384                          | aberta  |
| abrir um título                       |        3 |      0 | 0 (0%)     |        0 | 339 / 360                   | 2.260 / 3.095 / 3.095      | 817 / 901                          | aberta  |
| voltar à lista                        |        3 |      0 | 0 (0%)     |        0 | 1.812 / 2.064               | 2.479 / 2.731 / 2.731      | 1.235 / 1.451                      | aberta  |
| segurar para baixo                    |        6 |      0 | 0 (0%)     |        0 | 72 / 88                     | 1.293 / 1.437 / 1.437      | 350 / 367                          | aberta  |
| Mais resultados                       |        3 |      0 | 0 (0%)     |        0 | 88 / 89                     | 1.532 / 1.623 / 1.623      | 968 / 1.018                        | aberta  |
| segurar para cima                     |        3 |      0 | 0 (0%)     |        0 | 46 / 69                     | 1.431 / 1.437 / 1.437      | 450 / 467                          | aberta  |

Custo de quadro (proxy): 1.785 quadros, média de 34,2 ms contra 6,06; os 18 mais lentos, média de 356,1 ms contra 16,67.

- **Setas rápidas não se perdem**, e abrir um título e voltar devolve o mesmo cartão.
- **Segurar a seta chega ao fim da lista antes de ela soltar.** O tempo da soltura até parar não se aplica a uma lista deste tamanho.
- **Segurar para cima passa do primeiro cartão** e para nos filtros.
- **Memória (PSS), do começo ao fim de cada execução:** 250 e 242 MB, 263 e 265, 259 e 247. Não cresceu.
- **Subir a partir de "Mais resultados"** cai em coluna diferente da que ela deixou.

### A grade e a barra de rolagem (#4878, 29/12)

Reanalisei as mesmas três gravações sem espelho. Mantive o relógio, os limiares e os comandos. Na segunda leitura, a região vai de x = 0 a 475 na imagem de 480 × 270, sem as quatro colunas da direita. A tabela acima continua valendo para a tela inteira. **A diferença entre as leituras é da medição. O app é o mesmo.**

| Comando                             |   n | Tela inteira, p50 (ms) | Grade, p50 / p95 (ms) | Maior intervalo sem quadro até a grade parar, p50 (ms) |
| ----------------------------------- | --: | ---------------------: | --------------------: | -----------------------------------------------------: |
| Descer                              |  15 |                    889 |             283 / 305 |                                                     58 |
| Subir                               |  15 |                    885 |             279 / 323 |                                                     54 |
| Três setas a cada 150 ms, da última |   6 |                    630 |               78 / 99 |                                                    100 |
| Segurar para baixo, da primeira     |   6 |                  1.293 |             728 / 768 |                                                    217 |
| Segurar para cima, da primeira      |   3 |                  1.431 |             830 / 837 |                                                    450 |

No primeiro percurso, comparei o quadro em que a grade para ao final. Nas primeiras três descidas, só x = 478 e 479 na faixa excluída diferem em mais de 12 níveis de cinza. São 94 pixels consecutivos por coluna, começando em y = 29, 75 e 121. É a barra de rolagem. A pausa de 367 ms precede o desaparecimento dela, com os cartões já parados. As seis rajadas deixaram a grade pronta em até 100 ms da última tecla. As imagens sozinhas não provam quando OK já funciona.

A [Apple](https://developer.apple.com/library/archive/documentation/General/Conceptual/AppleTV_PG/WorkingwiththeAppleTVRemote.html) ajusta o tempo da animação à velocidade do foco. No Finder, o caso lento é o toque isolado. Explorar usa o caminho comum de [ScrollView.arrowScroll](https://android.googlesource.com/platform/frameworks/base/+/android-9.0.0_r61/core/java/android/widget/ScrollView.java), sem o alinhamento por item do Início. Nesse caminho, o React Native TV repassa a seta ao Android sem usar a duração configurável do alinhamento.

O [Stremio](https://github.com/Stremio/stremio-web/pull/1658) reduziu os cartões redesenhados por seleção. Aqui o foco anda pelo Android e o contorno acompanha a própria vista. “Mais resultados” pede outra página e troca os cartões. Tirar a barra da análise manteve os 1.532 ms, com 968 ms sem quadro. A [Netflix](https://netflixtechblog.com/crafting-a-high-performance-tv-user-interface-using-react-3350e5a6ad3b) antecipa a montagem de telas. Antecipar outra página aqui exigiria uma leitura a mais antes de OK. Montar só parte da grade poderia deixar uma seta segurada sem destino. Não testei essas mudanças. Abrir e voltar também mantiveram os tempos originais nesta releitura, anterior à mudança de Voltar do #5328.

**Protótipo de 120 ms, só em Explorar na TV.** No Robolectric (Android 35), alternei A/B/A/B no mesmo teste de uma coluna com 12 cartões de 200 px numa janela de 300 px. A usa a rolagem normal e B usa o mesmo destino do Android com um OverScroller de 120 ms. Foram dez descidas isoladas por rodada. Avancei o relógio de 10 em 10 ms e li a posição após o pré-desenho e o cálculo da rolagem. Nos dois pares, a mediana até o pixel final foi de 200 ms em A e 100 ms em B. Cada seta mudou o foco uma vez, sem inversão da posição nos quadros amostrados. O observador de rolagem recebeu primeiro o destino nas duas versões, antes do primeiro quadro. A mediana de chamadas por passo foi de 37 para 11. O botão da próxima página só lê quando acionado.

Essa comparação usa ScrollView e relógio simulado. Faltam os quadros apresentados pelo Fire Stick, a confirmação do destino de OK no app, os tempos de página e os custos de quadro. O devq 246 tem os dois APKs isolados com dados sintéticos. A meta de 100 ms continua aberta.

## Ajustes ([#4441](https://github.com/YgorPerez/filmes/issues/4441))

**Uma escolha mostra algum sinal em 76 ms e fica marcada em 142 ms. Andar entre os ajustes quase cumpre a meta: 93% em até 100 ms.** O que falta está em [#4879](https://github.com/YgorPerez/filmes/issues/4879).

A rota troca a qualidade máxima do aparelho entre 1080p e 720p, sai, volta, confere e desfaz.

| Comando                    | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta    |
| -------------------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------- |
| andar nos ajustes          |       30 |      0 | 28 (93%)   |        0 | 44 / 53                     | 48 / 878 / 893             | 45 / 367                           | parcial |
| abrir a página do aparelho |        4 |      0 | 0 (0%)     |        0 | 69 / 75                     | 1.968 / 1.988 / 1.988      | 1.318 / 1.318                      | aberta  |
| escolher a qualidade       |       24 |      0 | 0 (0%)     |        0 | 76 / 87                     | 142 / 159 / 160            | 76 / 87                            | aberta  |
| voltar                     |        2 |      0 | 0 (0%)     |        0 | 245 / 333                   | 1.964 / 2.035 / 2.035      | 1.318 / 1.318                      | aberta  |

Custo de quadro (proxy): 359 quadros, média de 17,1 ms contra 6,06; os 4 mais lentos, média de 99,0 ms contra 16,67.

- **O valor ficou.** 720p continuava marcado ao reabrir a página, nas duas execuções, e as duas terminaram de volta em 1080p.
- **Os dois passos de 0,9 s** são os que fazem a página rolar.
- **Salvar com atraso e falhar ao salvar não foram testados.** Este ajuste vale só para o aparelho. Falta um que passe pelo servidor, com um perfil de teste.

## Perfil e conta ([#4447](https://github.com/YgorPerez/filmes/issues/4447))

**Andar na troca de perfil cumpre a meta: 36 de 36, em 42 ms. Abrir essa troca leva 1,8 s, dos quais 1,5 s sem um quadro.** O que falta está em [#4880](https://github.com/YgorPerez/filmes/issues/4880).

A rota anda no seletor, entra no perfil em uso, abre a troca de perfil três vezes sem trocar e vai de Você a Ajustes e à conta.

| Comando                  | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| andar no seletor         |       18 |      0 | 15 (83%)   |        0 | 59 / 226                    | 59 / 276 / 276             | 59 / 226                           | parcial  |
| setas rápidas no seletor |        3 |      0 | 3 (100%)   |        0 | 58 / 66                     | 42 / 66 / 66               | 150 / 150                          | cumprida |
| entrar no perfil         |        3 |      0 | 0 (0%)     |        0 | 664 / 673                   | 3.009 / 3.016 / 3.016      | 834 / 1.034                        | aberta   |
| abrir o menu             |        3 |      0 | 0 (0%)     |        0 | 207 / 360                   | 551 / 677 / 677            | 234 / 317                          | aberta   |
| andar no menu            |        3 |      0 | 0 (0%)     |        1 | 76 / 79                     | 124 / 126 / 126            | 76 / 79                            | aberta   |
| abrir a troca de perfil  |        9 |      0 | 0 (0%)     |        0 | 385 / 753                   | 1.790 / 1.868 / 1.868      | 1.490 / 1.490                      | aberta   |
| andar na troca de perfil |       36 |      0 | 36 (100%)  |        0 | 38 / 50                     | 42 / 71 / 78               | 42 / 78                            | cumprida |
| ficar no mesmo perfil    |        9 |      0 | 0 (0%)     |        0 | 83 / 91                     | 351 / 384 / 384            | 195 / 246                          | aberta   |
| abrir Você               |        3 |      0 | 0 (0%)     |        0 | 315 / 330                   | 2.484 / 2.533 / 2.533      | 1.134 / 1.185                      | aberta   |
| abrir Ajustes            |        3 |      0 | 0 (0%)     |        0 | 150 / 180                   | 2.128 / 2.152 / 2.152      | 1.101 / 1.101                      | aberta   |
| abrir a conta            |        3 |      0 | 0 (0%)     |        0 | 77 / 78                     | 2.346 / 2.363 / 2.363      | 1.018 / 1.034                      | aberta   |
| voltar                   |        3 |      0 | 0 (0%)     |        0 | 350 / 367                   | 2.286 / 2.340 / 2.340      | 1.285 / 1.301                      | aberta   |

Custo de quadro (proxy): 1.027 quadros, média de 46,9 ms contra 6,06; os 11 mais lentos, média de 770,4 ms contra 16,67.

- **O perfil ativo, o menu e a página sempre concordaram.**
- **Trocar de perfil de verdade ficou de fora.** Falta um perfil de teste, e a TV só acrescenta uma Pessoa que já existe. Tirar alguém pela TV mantém o perfil e o histórico, e apagar de vez só pelo site, com o login do Dono.

## Sessões e votação ([#4450](https://github.com/YgorPerez/filmes/issues/4450))

**Andar em Sessões responde em 78 ms, com 88% na meta. Abrir a lista das que faltam contar leva 309 ms, e voltar, 307.** O que falta está em [#4881](https://github.com/YgorPerez/filmes/issues/4881).

A rota anda na página e abre e fecha a lista três vezes. Não abre nenhuma Sessão.

| Comando                             | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta    |
| ----------------------------------- | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | ------- |
| andar em Sessões                    |       24 |      0 | 21 (88%)   |        0 | 74 / 86                     | 78 / 906 / 909             | 78 / 367                           | parcial |
| abrir a lista das que faltam contar |        9 |      0 | 0 (0%)     |        0 | 102 / 118                   | 309 / 347 / 347            | 217 / 234                          | aberta  |
| voltar                              |        9 |      0 | 0 (0%)     |        0 | 307 / 374                   | 307 / 374 / 374            | 307 / 374                          | aberta  |

Custo de quadro (proxy): 539 quadros, média de 22,6 ms contra 6,06; os 6 mais lentos, média de 131,2 ms contra 16,67.

- **Votar, avançar e o voto repetido não foram medidos.** Falta uma Sessão de teste. A TV não apaga uma Sessão, só o site.
- **Defeito visto:** ao voltar da lista, o foco cai em "+ O que assistir?", e não na linha de onde ela saiu.
- **Os passos de 0,9 s** são os que fazem a página rolar.

## Player ([#4444](https://github.com/YgorPerez/filmes/issues/4444))

**Avançar e voltar respondem em 48 ms, mas o botão de pausar leva 0,9 s para mudar.** O que falta está em [#4907](https://github.com/YgorPerez/filmes/issues/4907).

**Este APK é outro.** O app medido nos outros fluxos não tem o motor de torrents, e nenhum filme toca nele. O daqui é o mesmo APK com as duas bibliotecas do motor da versão de produção 1140 (`libengine-jni.so` e `librivulet-engine.so`), assinado com a mesma chave de teste. SHA-256: `87786a419e3d349d76eb9ebbf40610b55b35884e677458b78c9a19576b085930`. Nenhum outro arquivo mudou. Compare estes números só com os de outro app que tenha o motor.

O filme de teste é um que ninguém da Casa tinha começado, em 1080p, por torrent, aberto à mão. Duas execuções de cada rota em 28/12/2026, das 05h45 às 05h51, sem espelho antes nem depois. Uma rota mostra os controles, pausa, continua e esconde, cinco vezes. A outra, com o filme pausado, anda 10 s para a direita e para a esquerda, em toques, em três setas seguidas e com a seta segurada.

| Comando                                    | Amostras | Falhas | Até 100 ms | Ambíguas | Primeira mudança, p50 / p95 | Resposta, p50 / p95 / pior | Maior tempo sem quadro, p50 / pior | Meta     |
| ------------------------------------------ | -------: | -----: | ---------- | -------: | --------------------------- | -------------------------- | ---------------------------------- | -------- |
| mostrar os controles                       |       10 |      0 | 4 (40%)    |        0 | 37 / 68                     | 170 / 550 / 550            | 167 / 448                          | parcial  |
| pausar, até o ícone de reproduzir          |       10 |      0 | 0 (0%)     |        0 | 104 / 1.322                 | 871 / 1.847 / 1.847        | 797 / 1.468                        | aberta   |
| continuar, até o ícone de pausar           |       10 |      0 | 0 (0%)     |        0 | 55 / 880                    | 880 / 1.212 / 1.212        | 834 / 1.151                        | aberta   |
| esconder os controles                      |       10 |      0 | 6 (60%)    |        0 | 75 / 152                    | 75 / 152 / 152             | 75 / 133                           | parcial  |
| primeira seta, com os controles escondidos |        2 |      0 | 0 (0%)     |        0 | 252 / 304                   | 252 / 304 / 304            | 238 / 245                          | aberta   |
| avançar ou voltar 10 s                     |       18 |      0 | 16 (89%)   |        1 | 48 / 135                    | 48 / 135 / 135             | 39 / 126                           | parcial  |
| três setas seguidas (150 ms)               |        6 |      0 | 6 (100%)   |        0 | —                           | 41 / 49 / 49               | 150 / 167                          | cumprida |
| seta segurada, da última repetição         |        4 |      0 | 4 (100%)   |        0 | —                           | 41 / 50 / 50               | 501 / 751                          | cumprida |

Custo de quadro (proxy): 465 quadros, média de 9,4 ms contra 6,06; os 5 mais lentos, média de 67,3 ms contra 16,67.

- **Resposta de um avanço** é o tempo escrito na barra. A imagem do lugar novo chega depois: 1,3 s na mediana e 2,0 s no pior toque. Isso é a busca do vídeo, e não conta contra a meta do comando.
- **O lugar final está certo em todos os avanços:** 10 s por toque, 30 s em três setas, e a seta segurada voltou ao ponto de onde saiu.
- **Três setas seguidas** pedem o segundo e o terceiro avanço enquanto o vídeo do primeiro ainda não chegou. A barra respondeu a tempo nas seis vezes.
- **O tempo da barra fica sobre o filme.** O julgamento compara só os traços claros dos números, e não a imagem embaixo deles. A primeira versão comparava os dois e dava 1,2 s para um avanço que respondia em 40 ms.
- **Pista para o botão:** o ícone só muda quando `refreshControls` roda, e um temporizador de 500 ms o chama. Isso não explica o atraso inteiro.
- **Não foram medidos:** pausar ou mostrar os controles enquanto o vídeo carrega, e avançar com o filme tocando.

As duas metas cumpridas têm só 6 e 4 amostras.

Depois da medida, o filme saiu de Continuar assistindo, os outros cartões ficaram como estavam, o cache do app de teste foi apagado, e o APK sem motor voltou.

### O custo de avisar o controle remoto (#4907)

O teste de pausa já passava na base. O botão atualizava o ícone na hora, mas a TV montava dois relatórios para o controle no celular na mesma thread. O #4955 já tinha eliminado uma leitura da lista inteira por fonte. Agora o player guarda os nomes enquanto a lista e as escolhas forem as mesmas. Com 194 fontes, a mediana do tempo nos dois relatórios caiu de 61,6 para 6,6 ms ao pausar e de 66,4 para 7,5 ms ao continuar. A pausa melhorou nos dois pares (81 → 36 e 80 → 31 ms). Não dá para atribuir os 0,9 s da versão 1144 só a esse trabalho.

O devq 65 alternou A/B/A/B no AFTSS sem espelhamento, cinco ciclos por rodada, sem timeout. A é a base f298bc5d9 e B inclui a correção do PR #5175. Cada pacote isolado tocou o mesmo clipe sintético local com um controle simulado. O relógio vai do envio da tecla dentro do app ao fim do quadro que desenhou a resposta (FrameMetrics). Só compare A com B. O teste não inclui o controle físico, o painel nem o motor de torrents.

| Comando                                | Amostras por versão | A, mediana / pior (ms) | B, mediana / pior (ms) | Até 100 ms, A → B |
| -------------------------------------- | ------------------: | ---------------------: | ---------------------: | ----------------: |
| Mostrar                                |                  10 |                20 / 28 |                22 / 28 |           10 → 10 |
| Pausar                                 |                  10 |               80 / 190 |                32 / 80 |            8 → 10 |
| Continuar                              |                  10 |               83 / 120 |                33 / 39 |            9 → 10 |
| Esconder                               |                  20 |                15 / 20 |                15 / 22 |           20 → 20 |
| Primeira seta com controles escondidos |                  10 |               29 / 140 |               32 / 128 |             8 → 8 |
| Passo de 10 s em reprodução            |                  10 |                19 / 31 |                22 / 29 |           10 → 10 |
| Três setas a cada 150 ms, por tecla    |                  30 |                24 / 52 |                23 / 31 |           30 → 30 |
| Mostrar enquanto carrega               |                  10 |                22 / 30 |                22 / 28 |           10 → 10 |
| Pausar enquanto carrega                |                  10 |                56 / 63 |                32 / 43 |           10 → 10 |
| Continuar enquanto carrega             |                  10 |                60 / 74 |                28 / 36 |           10 → 10 |
| Esconder enquanto carrega              |                  10 |                14 / 21 |                16 / 22 |           10 → 10 |
| Primeira seta enquanto carrega         |                  10 |                33 / 48 |                33 / 45 |           10 → 10 |

Em cada rodada, só a primeira seta da reprodução passou de 100 ms entre as setas. Em B o desenho começou em 37 e 42 ms, mas os quadros terminaram em 120 e 128 ms. Nenhum relatório rodou nessas teclas. Desde o primeiro comando, o custo médio de quadro e a média do 1% mais lento ficaram em 13,8 e 124,4 ms em A e 11,3 e 89,3 ms em B. As duas metas de quadro continuam abertas. A seta segurada não foi repetida.

## Os fluxos de novo, no segundo Fire Stick (#4877, 31/12)

**Na regravação, nenhum fluxo cumpre a meta inteira. O sinal de que a tecla chegou vem em até 100 ms quando o foco só anda, e abrir ou voltar de uma página continua entre 0,5 e 2,5 s na mediana.**

Aparelho: Fire Stick AFTMM, Fire OS 6 (Android 7.1.2), 1920 × 1080 a 59,94 Hz. App: `cloud.temestudo.finder.debug`, versionCode 1149, compilação otimizada de `2106e257ab`, SHA-256 `ede97c7be1cad7321eaf1d3fd2dca3cb1bae492e6e75a16e365dfe6d149fbce2`. Pedido 592 do `devq`, 41 minutos de gravação. O juiz é o mesmo das tabelas acima, já sem a barra de rolagem.

**Não compare com as tabelas de 28/12 para dizer se melhorou.** O aparelho, o Fire OS e o tipo de compilação são outros. O ganho de cada mudança é o medido em pares, na issue dela.

| Fluxo                | Comando                                  | Amostras | Até 100 ms | Primeira mudança, p50 / p95 | Resposta, p50 / p95 | Meta    |
| -------------------- | ---------------------------------------- | -------: | ---------: | --------------------------- | ------------------- | ------- |
| Menu                 | abrir o menu                             |       12 |          0 | 63 / 91                     | 141 / 181           | aberta  |
| Menu                 | andar no menu                            |       30 |          1 | 58 / 74                     | 116 / 129           | parcial |
| Menu                 | abrir uma página                         |       10 |          0 | 370 / 663                   | 1.664 / 3.092       | aberta  |
| Menu                 | mudar de sentido no menu                 |        6 |          1 | 78 / 86                     | 104 / 113           | parcial |
| Menu                 | trocar de destino enquanto a página abre |        2 |          0 | 335 / 367                   | 1.934 / 1.984       | aberta  |
| Menu                 | voltar                                   |        2 |          0 | 628 / 650                   | 1.062 / 1.083       | aberta  |
| Troca de destino     | trocar de destino enquanto a página abre |        3 |          0 | 365 / 365                   | 1.966 / 2.534       | aberta  |
| Troca de destino     | voltar                                   |        3 |          0 | 506 / 625                   | 973 / 1.126         | aberta  |
| Listas               | andar na fileira                         |       12 |          0 | 76 / 99                     | 128 / 141           | aberta  |
| Listas               | descer uma fileira                       |       10 |          0 | 63 / 79                     | 568 / 714           | aberta  |
| Listas               | subir uma fileira                        |       10 |          0 | 61 / 86                     | 728 / 828           | aberta  |
| Listas               | três setas rápidas                       |        4 |          0 | 71 / 85                     | 622 / 667           | aberta  |
| Listas               | abrir um título                          |        2 |          0 | 539 / 550                   | 1.901 / 2.792       | aberta  |
| Listas               | voltar à lista                           |        2 |          0 | 506 / 989                   | 2.191 / 2.257       | aberta  |
| Listas               | segurar para baixo                       |        4 |          0 | 73 / 84                     | 1.257 / 1.310       | aberta  |
| Listas               | carregar mais resultados                 |        2 |          0 | 68 / 81                     | 1.436 / 2.433       | aberta  |
| Listas               | segurar para cima                        |        2 |          0 | 70 / 78                     | 1.338 / 1.380       | aberta  |
| Busca                | andar no teclado                         |       54 |          1 | 63 / 74                     | 116 / 132           | parcial |
| Busca                | digitar uma letra                        |       12 |          0 | 232 / 350                   | 493 / 2.405         | aberta  |
| Busca                | apagar uma letra                         |        4 |          0 | 224 / 290                   | 224 / 290           | aberta  |
| Busca                | limpar a busca                           |        2 |          0 | 492 / 506                   | 539 / 542           | aberta  |
| Busca                | ir aos resultados                        |        2 |          0 | 66 / 76                     | 209 / 216           | aberta  |
| Busca                | abrir um título                          |        2 |          0 | 445 / 628                   | 1.296 / 1.530       | aberta  |
| Busca                | voltar                                   |        2 |          0 | 444 / 804                   | 1.004 / 1.228       | aberta  |
| Busca rápida         | digitar rápido                           |        4 |          0 | 222 / 566                   | 351 / 1.935         | aberta  |
| Busca sem resultado  | andar no teclado                         |       17 |          2 | 58 / 73                     | 111 / 139           | parcial |
| Busca sem resultado  | digitar uma letra                        |        3 |          0 | 221 / 228                   | 357 / 371           | aberta  |
| Busca sem resultado  | limpar a busca                           |        1 |          0 | 493 / 493                   | 493 / 493           | aberta  |
| Busca e volta        | apagar uma letra                         |        4 |          0 | 324 / —                     | 472 / 1.626         | aberta  |
| Busca e volta        | limpar a busca                           |        1 |          0 | 438 / 438                   | 438 / 438           | aberta  |
| Busca e volta        | ir aos resultados                        |        3 |          0 | 45 / 64                     | 246 / 278           | aberta  |
| Busca e volta        | abrir um título                          |        3 |          0 | 415 / 445                   | 682 / 1.446         | aberta  |
| Busca e volta        | voltar                                   |        3 |          0 | 404 / 670                   | 1.020 / 2.272       | aberta  |
| Ajustes              | andar nos ajustes                        |       15 |         14 | 66 / 69                     | 66 / 209            | parcial |
| Ajustes              | abrir a página do aparelho               |        2 |          0 | 83 / 114                    | 481 / 483           | aberta  |
| Ajustes              | escolher a qualidade                     |       12 |          0 | 92 / 102                    | 159 / 178           | aberta  |
| Ajustes              | voltar                                   |        1 |          0 | 284 / 284                   | 501 / 501           | aberta  |
| Série (relógio ruim) | abrir uma série                          |        3 |          0 | 351 / 570                   | 718 / 1.938         | aberta  |
| Série (relógio ruim) | voltar                                   |        3 |          0 | 398 / 417                   | 2.083 / 2.086       | aberta  |
| Série (relógio ruim) | andar nos botões                         |        4 |          0 | 64 / 71                     | 110 / 114           | aberta  |

Com menos de 20 amostras, o p95 é o pior caso ou quase.

- **Série:** o relógio de um quadro ficou a 99,6 ms da mediana, contra no máximo 9,5 nos outros fluxos. Esses tempos servem só de indicação.
- **Busca e volta:** uma das quatro letras apagadas não teve primeira mudança reconhecida.
- **Perturbação:** os primeiros 27 minutos (o primeiro menu, a série, os dois toques, a primeira lista e parte da primeira busca) não puderam ser conferidos no log do Stick.
- **Ajustes:** a qualidade terminou em 4K, como estava antes.

### O que mudou por último ao abrir e voltar

O pedido 597 releu 45 trocas de página do pedido 592. Só a volta a Buscar passou na [regra definida antes da releitura](https://github.com/YgorPerez/filmes/issues/4877). Em quatro das cinco voltas, na metade da espera só as colunas 469 a 471 ainda mudavam mais de seis tons de cinza. Sem a barra e duas colunas de folga de cada lado, a mediana das cinco caiu de 2.271 para 1.020 ms. A tabela acima corrige só as duas linhas de volta a Buscar. É uma correção da medida na mesma gravação.

- **Busca** teve respostas em 1.004 e 1.228 ms. **Busca e volta** teve 1.020 e 790 ms nas duas primeiras voltas. Na terceira, a coluna 193 também mudou. A releitura manteve os 2.272 ms originais nela, portanto o p95 é conservador.
- **Menu e troca de destino** terminaram em geral com mudanças espalhadas pelo conteúdo. Na segunda passagem pelo menu, ao abrir Buscar, os últimos cinco quadrados ficaram na borda direita (x = 464, y de 30 a 94). Ainda havia mudanças fora da borda até 2.178 dos 2.395 ms. Um caso isolado não justifica descontar a barra ao abrir.
- **Listas** terminou de abrir os títulos na metade direita, em cima. Ao carregar mais, mudaram os resultados até a parte de baixo. Na volta, mudaram quadrados espalhados pela lista. Numa das voltas, houve uma mudança tardia perto de 2,19 s depois de a maior parte parar por volta de 1,7 s.
- **Busca e série** terminaram de abrir os títulos em áreas que variam de uma abertura para outra. **Ajustes** mudou em quase toda a largura ao abrir e voltar. Nos outros 40 comandos fora das cinco voltas a Buscar, ainda mudavam de 134 a 427 colunas na metade da espera.
- **Voltar da série** deixou de 7 a 23 quadrados de 16 pixels de lado espalhados pela página mudando juntos entre 2.037 e 2.086 ms, com quase tudo pronto perto de 1,1 s. Sem cruzar com os quadros apresentados pelo app, não dá para separar uma atualização dele de um efeito da gravação nessa volta e na de Listas. Os tempos continuam na tabela.

### O que ficou sem medir

- **Abertura e perfil:** a rota anda para a direita e volta para a esquerda no seletor. Neste Stick o perfil de teste é o último, e ela terminaria no perfil de outra pessoa. A conferência da tela parou a rota da abertura antes do OK, e a do perfil não foi tentada.
- **Filme e abas:** depois das setas da rota, o foco estava em "Já vi", sem abas ao lado. Os OKs trocariam a marca do perfil, e a rota não foi gravada.
- **Sessões:** o perfil de teste não tem nenhuma.
- **Player:** esta compilação não tem o motor de torrent.

### Dois toques cedo

O toque conta como perdido quando o foco termina num lugar diferente do controle, em que os mesmos toques vêm tarde. No para cima, só contam os dados pelo menos 300 ms depois de o foco voltar ao Início.

| Toque                                 | Quando                                  | Rodadas | Resultado                          |
| ------------------------------------- | --------------------------------------- | ------: | ---------------------------------- |
| Para baixo, ao entrar no perfil       | 950 a 1.200 ms depois do OK             |      10 | nenhum perdido                     |
| Para cima, ao voltar por Explorar     | 600 a 2.600 ms depois do Voltar         |       6 | nenhum perdido                     |
| Para cima, ao voltar direto do título | 1.300 ms depois do Voltar               |       1 | funcionou                          |
| Para cima, ao voltar direto do título | 200, 400, 600 e 900 ms depois do Voltar |       4 | o Início ficou na mesma prateleira |

Os quatro da última linha não contam como perdidos por essa regra. Na única rodada que acompanhou o foco nesse caminho, ele ainda estava na página do título 843 ms depois do Voltar, e já no Início numa leitura terminada em 1.738 ms. Ler o foco também atrasa o app, e por isso o de 900 ms fica em dúvida. A pessoa sente uma espera de cerca de 1 s ao voltar, em que a seta não anda no Início. Entre 900 e 1.300 ms não houve toque.

## O que os fluxos têm em comum

- **Abrir e voltar.** Em quase todos, a tela nova leva de 2 a 3 s, com 0,8 a 1,5 s sem quadro. Sessões é a exceção, com 0,3 s. Uma causa só pode estar por trás de vários tickets, e vale investigá-la antes de tratar cada tela.
- **Rolar.** Onde o foco faz a página rolar, a tela para uns 0,9 s depois da tecla, em Listas, Ajustes e Sessões. Um número tão estável parece a duração da animação.
- **JIT.** O [#4409](2026-12-27-tv-focus-trace.md) achou a compilação JIT disputando a CPU. O [#4703](https://github.com/YgorPerez/filmes/issues/4703) trata disso, e nada foi testado de novo aqui.

Nenhum fluxo do Finder mudou: a matriz de paridade não se aplica.
