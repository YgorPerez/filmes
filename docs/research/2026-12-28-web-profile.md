# Perfil e Conta no site (#4841)

Descartamos a candidata. A primeira abertura do menu com mouse variou nos dois sentidos. Depois de escolher o primeiro rosto, o Início ficou pronto mais tarde com mouse nos dois pares. A carga da máquina variou e não dá para atribuir o atraso a uma das mudanças.

## O que foi comparado

A base foi `64c9d3105` de `spec/4418-follow-ups`. A candidata reuniu três mudanças temporárias, sem as mudanças de prateleiras do #5211. O teste avalia o conjunto.

- No primeiro clique, se o painel e o popover já tinham terminado de carregar, montar o menu no mesmo evento, poupando uma passagem pelo efeito. A ideia vem do [guia do React sobre eventos e efeitos](https://react.dev/learn/you-might-not-need-an-effect). Custaria controlar mais um estado de prontidão e garantir que ele ainda corresponde ao painel.
- Em Você e Ajustes, só procurar links para devolver o foco quando havia um destino salvo na entrada do histórico. É uma condição a mais e não reduz o trabalho quando há foco a restaurar.
- Na primeira renderização das prateleiras, usar uma consulta de ponteiro por largura com inscrição estável para todas as fileiras, como orienta a [referência de useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore). Isso mantém duas consultas por documento e exige conferir mudanças de ponteiro, hidratação e redimensionamento.

Os dois builds mantiveram a leitura dos rostos, o documento novo na troca, a limpeza dos dados, a duração da transição e o momento de carregar cada recurso. Nenhum perfil foi antecipado. A candidata não mudou as consultas de Conta nem o cálculo de prateleiras no servidor.

## Rodadas alternadas

Em `frontend/`, com Chrome sem janela, fixture local, login falso, pôsteres locais e um worker. Usamos [o protocolo de #4449](2026-12-28-web-flow-baselines.md#como-repetir) com `-g "on the profiles"`, projetos mobile e desktop. Guardamos cada build em uma pasta separada e recolocamos o correspondente em `.output` antes de repetir com `E2E_BUILT=1`. Cada coluna usa a primeira passagem completa de cada entrada. A primeira execução da base pediu duas passagens e as seguintes pediram uma. O mouse precede o teclado no desktop. Os dois números separados por barra seguem a ordem dos comandos na passagem.

Tempo em ms desde a pressão até o primeiro sinal correto, salvo nas linhas que dizem “pronto”. O Início pronto é o destino reconhecido pelo teste, com o perfil correto e sem indicador de espera. Não mede o instante de pintura de cada pôster. A pausa é o maior intervalo entre quadros durante cada troca.

| Entrada e comando                     |    Base 1 | Candidata 1 |    Base 2 | Candidata 2 |
| ------------------------------------- | --------: | ----------: | --------: | ----------: |
| Mouse, Ajustes                        |        75 |          70 |        69 |          79 |
| Mouse, Conta                          |        64 |          63 |        65 |          68 |
| Mouse, voltar                         |     65/66 |       66/67 |     65/66 |       67/70 |
| Mouse, abrir menu pela primeira vez   |       113 |         117 |       122 |         114 |
| Mouse, fechar menu                    |       186 |         187 |       187 |         186 |
| Mouse, reabrir                        |     84/71 |       90/70 |     78/65 |       83/79 |
| Mouse, escolher perfil                |     65/65 |       65/64 |     66/66 |       64/64 |
| Mouse, Início pronto                  |   758/267 |     999/323 |   694/246 |    1259/344 |
| Mouse, pausa na troca                 |    566/39 |      463/59 |    501/35 |      685/56 |
| Mouse, Você                           |       8/9 |         9/9 |       9/9 |        10/8 |
| Teclado, abrir menu pela primeira vez |       123 |         117 |         — |           — |
| Teclado, fechar menu                  |       136 |         133 |         — |           — |
| Teclado, reabrir                      |     29/17 |       28/12 |         — |           — |
| Toque simulado, Ajustes               |       112 |         117 |       147 |         220 |
| Toque simulado, Conta                 |       100 |         116 |        94 |         125 |
| Toque simulado, voltar                |   106/105 |     122/120 |   107/105 |     158/208 |
| Toque simulado, escolher perfil       |     85/78 |       88/85 |     84/75 |      95/112 |
| Toque simulado, Início pronto         | 1259/1051 |   1186/1725 | 1253/1061 |   2206/3067 |
| Toque simulado, pausa na troca        |   320/246 |     826/913 |   324/240 |   1186/1647 |
| Toque simulado, Você                  |     27/29 |       82/43 |     26/26 |      68/167 |

Índice de velocidade do desktop em ordem de execução, 1954, 2810, 3386 e 1909. No celular simulado, 2820, 2835, 2936 e 1538. O primeiro par de toque teve índices próximos e mesmo ali a segunda troca passou de 1051 para 1725 ms. O segundo par teve forte variação de carga. Não há estimativa confiável de percentil 95, do pior 1% dos quadros ou de desempenho em aparelho físico.

O teste grava a passagem ao concluí-la. Na segunda passagem de teclado da base 1 e nas duas execuções da rodada 2, o botão para voltar ao primeiro perfil não apareceu em 20 s. Repetir o desktop da base sozinho reproduziu a falha. Excluímos essa repetição e as passagens incompletas. Nenhuma passagem incluída registrou nomes conflitantes. Isso não cobre o que aconteceu nas passagens interrompidas.

## O que continua aberto

O fechamento mede até o menu sumir. Os 120 ms da opacidade já excedem a meta de 100 ms. Com mouse, os 50 ms de pressão deixam menos de 50 ms para animação e demais custos juntos. Encurtar a transição depende do Dono. Medir o começo do movimento responderia a outra pergunta.

Continuam no #4841 a falha intermitente de teclado, o custo por quadro, a separação entre servidor e primeira renderização do Início e os tempos de navegação. A comparação não justifica mudar a política de carregamento.
