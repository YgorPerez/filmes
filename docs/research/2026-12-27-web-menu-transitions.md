# Finder na web · Abas, páginas e menus ([#4431](https://github.com/YgorPerez/filmes/issues/4431))

**Uma aba agora é marcada quando ela a aperta.** No celular emulado, a marca de uma página já vista caiu de 159 para 40 ms (mediana), e as 64 medições ficaram abaixo de 100 ms, contra nenhuma antes. No computador, com o mouse, caiu de 82 para 31 ms. As páginas chegam no mesmo tempo de antes. A barra de abas também deixou de sumir enquanto o código de uma página carrega: no celular emulado, de Explorar para Sessões, ela ficava cerca de 3 segundos fora da tela. Continuam abertos o menu de um cartão e o Voltar no celular, e o menu do perfil no computador.

## O que foi medido

A mesma máquina, a mesma Conta e os mesmos perfis do [#4426](2026-12-27-web-first-command.md): Ryzen 7 250, Chrome 159.0.8154.112 headless, computador de 1280 × 720 e Pixel 7 **emulado**. O build de produção de `06bc02901` (base) contra o mesmo com a mudança. Contexto novo do Chrome a cada abertura, sem cache e sem service worker.

O celular emulado compara versões. Não prova o que um aparelho físico faz. O teclado não se aplica a ele, e o toque não se aplica ao computador.

Cada abertura visita as cinco abas pela primeira vez e depois de novo, desce 600 px em Explorar e no Início, sai e volta, abre e fecha três vezes o menu de um cartão e, no computador, o do perfil. Depois recomeça e muda de ideia oito vezes: aperta uma aba e outra 10 a 160 ms depois de soltar a primeira.

- **Início do tempo:** o evento `pointerdown` ou `keydown` do último comando. O mouse e o toque ficam 50 ms abaixados, e esses 50 ms estão nos números. O Voltar é uma chamada ao histórico, porque o Chrome headless não tem o botão: conta da chamada, não de uma entrada.
- **Resposta:** a aba pedida tem a aparência da atual e as outras não, ou o menu aparece, ou começa a sair. Um comando que termina errado conta como falha.
- **No lugar:** a marca, o `aria-current`, o título da página e o que um toque no meio da tela alcança são todos da aba pedida, sem esqueleto, na altura em que ela a deixou. Um menu tem as opções e parou de se mover.

As versões se alternaram em ABBA por 8 rodadas de uma abertura por entrada. Cada rodada esperou a CPU abaixo de 25% de uso. Outras sessões rodaram testes durante algumas (carga de 3 a 19), e nenhuma amostra saiu da conta.

## Resposta ao comando

Tempos em ms. Os 1.584 comandos, 792 por versão, tiveram resposta e terminaram certos.

| Perfil e entrada    | Comando                  | Base: até 100 / p50 / p95 / pior | Nova: até 100 / p50 / p95 / pior | Meta        |
| ------------------- | ------------------------ | -------------------------------- | -------------------------------- | ----------- |
| Celular, toque      | primeira aba da abertura | 0 de 8 / 159 / 257 / 257         | **8 de 8 / 57 / 97 / 97**        | cumprida \* |
| Celular, toque      | página nova              | 0 de 32 / 146 / 232 / 287        | **32 de 32 / 41 / 80 / 84**      | cumprida \* |
| Celular, toque      | página já vista          | 0 de 64 / 159 / 243 / 352        | **64 de 64 / 40 / 50 / 66**      | cumprida \* |
| Celular, toque      | mudar de ideia           | 0 de 64 / 151 / 255 / 361        | **63 de 64 / 42 / 53 / 179**     | cumprida \* |
| Celular, toque      | voltar                   | 6 de 16 / 123 / 305 / 305        | 6 de 16 / 129 / 262 / 262        | aberta      |
| Celular, toque      | menu do cartão, primeira | 0 de 8 / 457 / 589 / 589         | 0 de 8 / 448 / 544 / 544         | aberta      |
| Celular, toque      | menu do cartão, depois   | 0 de 16 / 156 / 213 / 213        | 0 de 16 / 136 / 188 / 188        | aberta      |
| Celular, toque      | fechar o menu do cartão  | 22 de 24 / 9 / 218 / 233         | 24 de 24 / 7 / 13 / 14           | cumprida \* |
| Computador, mouse   | primeira aba da abertura | 8 de 8 / 80 / 81 / 81            | 8 de 8 / 30 / 31 / 31            | cumprida    |
| Computador, mouse   | página nova              | 30 de 32 / 82 / 103 / 117        | **32 de 32 / 31 / 32 / 32**      | cumprida    |
| Computador, mouse   | página já vista          | 58 de 64 / 82 / 129 / 159        | **64 de 64 / 31 / 32 / 34**      | cumprida    |
| Computador, mouse   | mudar de ideia           | 57 de 64 / 82 / 119 / 137        | **64 de 64 / 31 / 34 / 34**      | cumprida    |
| Computador, mouse   | voltar                   | 16 de 16 / 34 / 90 / 90          | 16 de 16 / 34 / 77 / 77          | cumprida    |
| Computador, mouse   | menu do cartão, primeira | 5 de 8 / 95 / 121 / 121          | 6 de 8 / 81 / 116 / 116          | aberta      |
| Computador, mouse   | menu do cartão, depois   | 15 de 16 / 82 / 109 / 109        | 16 de 16 / 82 / 96 / 96          | cumprida    |
| Computador, mouse   | fechar o menu do cartão  | 20 de 24 / 99 / 120 / 128        | 20 de 24 / 99 / 114 / 115        | aberta      |
| Computador, mouse   | menu do perfil, primeira | 0 de 8 / 149 / 214 / 214         | 0 de 8 / 149 / 178 / 178         | aberta      |
| Computador, mouse   | menu do perfil, depois   | 0 de 16 / 115 / 132 / 132        | 0 de 16 / 115 / 131 / 131        | aberta      |
| Computador, mouse   | fechar o menu do perfil  | 24 de 24 / 49 / 50 / 50          | 24 de 24 / 49 / 49 / 50          | cumprida    |
| Computador, teclado | todas as abas            | 167 de 168 / — / — / 123         | 168 de 168 / — / — / 96          | cumprida    |
| Computador, teclado | voltar                   | 15 de 16 / 33 / 110 / 110        | 16 de 16 / 34 / 98 / 98          | cumprida    |
| Computador, teclado | menu do cartão, primeira | 8 de 8 / 73 / 88 / 88            | 7 de 8 / 72 / 142 / 142          | aberta      |
| Computador, teclado | menu do cartão, depois   | 16 de 16 / 25 / 39 / 39          | 16 de 16 / 25 / 32 / 32          | cumprida    |
| Computador, teclado | menu do perfil, primeira | 0 de 8 / 108 / 129 / 129         | 0 de 8 / 107 / 127 / 127         | aberta      |
| Computador, teclado | menu do perfil, depois   | 16 de 16 / 58 / 73 / 73          | 16 de 16 / 57 / 67 / 67          | cumprida    |
| Computador, teclado | fechar um menu           | 48 de 48 / — / — / 65            | 48 de 48 / — / — / 62            | cumprida    |

\* Só no celular emulado. Num aparelho físico, continua aberta.

O maior tempo sem um quadro novo, em qualquer comando, foi de 506 ms na base e 435 na nova no celular, e de 142 ms nas duas no computador. É a troca da página, depois da marca.

## A página no lugar

Medianas em ms (p95 entre parênteses). A altura voltou certa em 48 de 48 vezes nas duas versões.

| Perfil e entrada  | Comando         | Base        | Nova        |
| ----------------- | --------------- | ----------- | ----------- |
| Celular, toque    | página nova     | 495 (3.625) | 491 (3.619) |
| Celular, toque    | página já vista | 159 (243)   | 161 (312)   |
| Celular, toque    | mudar de ideia  | 164 (554)   | 181 (547)   |
| Celular, toque    | voltar          | 123 (305)   | 129 (262)   |
| Computador, mouse | página nova     | 117 (682)   | 151 (682)   |
| Computador, mouse | página já vista | 82 (129)    | 82 (110)    |
| Computador, mouse | mudar de ideia  | 82 (165)    | 82 (170)    |

As medianas misturam passos de tempos bem diferentes. Comparado passo a passo, com as aberturas embaralhadas entre as versões, nenhum grupo difere (diferença média de −9 a +27 ms, p de 0,20 a 1,00). O maior, a página nova no celular, vem da primeira aba da abertura. Somada a outra série, em 36 aberturas, a diferença dela é de 9 ms (p de 0,60).

**A barra sumia.** Na base, ela desapareceu em 40 das 120 primeiras visitas a uma aba: de Explorar para Sessões nos dois perfis, e de Início para Explorar e de Amigos para Você no celular. Na nova, em nenhuma.

## Antes da hidratação

Seis aberturas frias por linha, com o comando dado logo depois da primeira pintura. O menu apertado se perdia em 6 de 6 vezes no toque e em 3 de 6 no teclado. Agora ele espera, esmaecido (`aria-busy`), e abre em 1.605 ms no celular e em 389 ms no teclado (medianas). **Nenhum menu se perde, e a meta de 100 ms continua aberta.** Com o mouse, nenhum se perdeu nas duas, mas a mediana foi de 158 para 336 ms com p95 igual (403 e 409): a amostra é pequena e depende de quanto faltava para hidratar.

## Movimento reduzido

Três aberturas por entrada e versão com `prefers-reduced-motion`. Tudo terminou certo, os menus abrem e fecham sem deslizar, e as marcas ficaram abaixo de 100 ms em todas as abas da versão nova.

## Trabalho dos quadros

O tempo da linha principal em cada quadro, tirado do trace de aberturas à parte: duas por entrada e versão no computador e dez no celular. Não inclui a GPU nem diz quando a tela mudou. As metas são uma média de até 6,1 ms (1000/165) e, no 1% mais lento, de até 16,7 ms (1000/60). O 1% é arredondado para cima.

| Perfil e entrada    | Movimento        | Base: quadros / média / 1% pior | Nova: quadros / média / 1% pior | Média (nova) | 1% pior |
| ------------------- | ---------------- | ------------------------------- | ------------------------------- | ------------ | ------- |
| Celular, toque      | um menu se move  | 1.307 / 9,2 / 120               | 1.314 / 11,0 / 194              | aberta       | aberta  |
| Celular, toque      | uma página troca | 3.600 / 13,0 / 250              | 3.498 / 15,4 / 304              | aberta       | aberta  |
| Computador, mouse   | um menu se move  | 322 / 4,7 / 53                  | 317 / 4,7 / 45                  | parcial      | aberta  |
| Computador, mouse   | uma página troca | 259 / 8,4 / 94                  | 240 / 8,5 / 87                  | aberta       | aberta  |
| Computador, teclado | um menu se move  | 276 / 5,3 / 52                  | 272 / 5,7 / 60                  | parcial      | aberta  |
| Computador, teclado | uma página troca | 185 / 13,7 / 172                | 175 / 12,3 / 89                 | aberta       | aberta  |

"Parcial" é a média que cabe no trabalho da linha principal, sem prova de que a tela mostrou 165 quadros por segundo.

**A mudança não provou ganho nem perda aqui.** No celular, a média de uma abertura inteira foi de 6,8 a 17,0 ms na base e de 7,0 a 22,7 na nova. As médias das dez são 9,7 e 11,1 (p de 0,46). Uma série anterior, com três aberturas de cada, tinha dado o contrário, com a nova à frente. A carga da máquina pesa mais que a diferença entre as versões, então uma perda pequena no celular não está descartada.

## Relógio e incerteza

A página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms), e não diz quando a tela física mudaria. O medidor custou perto de 0,3 ms por quadro no computador e 1 ms no celular, igual nas duas versões.

As linhas de "Antes da hidratação" e "Movimento reduzido" são de um build anterior da mudança, que só difere por devolver o foco também depois de um toque.

## As causas e o conserto

- **A marca tardia.** Ela só vinha quando o router desenhava a página. Agora o script do documento (`frontend/src/ui/early-press-script.ts`) marca a aba no `pointerdown`, e os 50 ms do dedo na tela pagam o desenho. Soltar fora devolve a marca.
- **A barra que sumia.** O esqueleto de cada página vem no mesmo arquivo dela. Enquanto o arquivo não chega, o router mostra o esqueleto padrão, que não tinha a barra. `WaitingPage` (`frontend/src/ui/page-skeleton.tsx`) o desenha na barra que já está carregada.
- **O comando perdido.** Início, Explorar e as páginas com login têm cada um a sua barra, e o link da aba atual é outro elemento. Quando a página troca com o botão do mouse abaixado, o link some e o navegador não dá o clique. O script o entrega à mesma aba da barra nova. É a causa dos "comandos seguintes perdidos" do #4426.
- **O foco perdido.** Pela mesma troca, o teclado voltava ao começo da página depois de cada aba. Agora fica nela.
- **O menu perdido.** O script guarda o último menu apertado antes da hidratação e o abre quando o React chega. Qualquer outro comando toma o lugar dele.

O custo de manter é esse script, um contexto do React e a troca de foco em `tab-bar.tsx`. O orçamento de JavaScript do Início não mudou: o script e o da introdução deixaram de ir também no JavaScript da página, onde não serviam.

## O que já se recomenda

- O modelo [RAIL](https://web.dev/articles/rail) pede resposta em menos de 100 ms e, para o que passa de 50 ms, um sinal enquanto o trabalho corre. A marca no `pointerdown` é esse sinal: não depende da página.
- O guia do [INP](https://web.dev/articles/optimize-inp) separa a espera da entrada, o trabalho dos eventos e a demora do quadro seguinte. Aqui a página inteira era desenhada antes do quadro que mostrava a marca.
- O navegador só dá o clique ao elemento em que o botão [desce e sobe](https://developer.mozilla.org/en-US/docs/Web/API/Element/click_event). Por isso o link trocado no meio o perdia.
- O router desenha o [`pendingComponent`](https://tanstack.com/router/latest/docs/framework/react/guide/data-loading) da rota depois de um prazo. Com ele dentro do arquivo da rota, só o padrão existe antes de o arquivo chegar, e foi nele que a barra entrou.

## O que foi testado e ficou de fora

- **Devolver o foco também depois de um toque.** Punha as páginas do celular no lugar cerca de 20 ms mais tarde, mesmo com a máquina parada. O `focus()` obriga o navegador a refazer o layout.
- **`@starting-style` no menu do perfil.** Mostrava o menu 33 ms antes na segunda abertura, mas sem a transição dela.

## O que falta

O ticket [#4693](https://github.com/YgorPerez/filmes/issues/4693) acompanha os menus, o Voltar e os quadros.

- **Menu do cartão no celular:** 448 ms na primeira abertura e 136 nas outras.
- **Menu do perfil no computador:** o Base UI gasta dois quadros até ele começar a aparecer. Com os 50 ms do botão, não cabe em 100.
- **Voltar no celular:** é o tempo de redesenhar a página.
- **Página nova no celular:** a primeira de Sessões leva 3,6 s, quase tudo rede.
- **Menu antes da hidratação,** pela seção acima.
- **Aparelho físico, GPU e cadência exibida.** Nada aqui os mede.

## #4693: os menus sem as outras telas

Medido em 2026-12-28 num PC mais lento que o das tabelas acima: compare as versões entre si, não com elas. São dez aberturas por linha (as linhas "de novo" têm vinte), alternadas entre a base e a nova. O tempo é a mediana do toque até o menu começar a aparecer.

| Comando                                   | Celular        | Computador, mouse | Computador, teclado | Estado                   |
| ----------------------------------------- | -------------- | ----------------- | ------------------- | ------------------------ |
| Menu do cartão, num Início novo           | 2.044 → 851 ms | 469 → 207         | 401 → 166           | parcial                  |
| Menu do cartão, primeira, depois das abas | 753 → 642      | 153 → 177         | 132 → 154           | aberto                   |
| Menu do cartão, de novo                   | 316 → 328      | 113 → 113         | 39 → 42             | aberto; teclado atingido |
| Fechar o menu do cartão                   | 366 → 367      | 131 → 131         | 67 → 69             | aberto; teclado atingido |
| Menu do perfil, num Início novo           | não há         | 420 → 291         | 417 → 280           | parcial                  |
| Menu do perfil, primeira, depois das abas | não há         | 237 → 165         | 175 → 153           | parcial                  |
| Menu do perfil, de novo                   | não há         | 146 → 146         | 78 → 79             | aberto; teclado atingido |
| Voltar                                    | 383 → 354      | 114 → 109         | 111 → 111           | aberto (#4930)           |

O primeiro menu do cartão depois das abas piorou 22 ms no computador. Na base, a página de Sessões trazia por acaso o arquivo do menu. Depois dessa medição, o ⋯ passou a carregá-lo quando o ponteiro ou o foco chega nele. O medidor aperta no mesmo instante em que chega, então não mostraria esse ganho, e a linha não foi medida de novo.

O pior 1% dos quadros de um menu foi de 338 para 322 ms no celular, de 74 para 76 com o mouse e de 65 para 78 com o teclado, com duas aberturas de cada. É pouco para provar ganho ou perda, e segue longe de 1000/60 ms.

### As causas

- **O menu do cartão trazia telas inteiras.** As peças dele estavam nos mesmos arquivos que as outras telas usam. Agora são arquivos próprios, perto de 34 kB, e o formulário de Nova lista vem depois que o menu abre.
- **O relatório de quadros lentos trazia 240 kB.** Quem envia um Relatório de falha dividia o arquivo com "Relatar problema". Um celular lento baixava e compilava essas telas, perto de 700 ms da linha principal, enquanto a Pessoa o usava.
- **O primeiro `toLocaleString` custava 170 ms.** Era a leitura dos números de pt-BR, para escrever as estrelas. Agora a vírgula é posta à mão, com o mesmo texto.
- **A espera do React.** Ele segura por até 300 ms o que toma o lugar de um `fallback`. Uma folha apertada antes de o arquivo chegar agora espera fora do `Suspense`.
- **O convite do app impedia o Chrome de guardar o Início.** A consulta do APK respondia `no-store`. Num Chrome com o convite sem resposta, o Voltar não restaurava a página, e com `no-cache` restaura.

### O que falta

O [#4986](https://github.com/YgorPerez/filmes/issues/4986) acompanha as linhas abertas e o menu antes da hidratação, em que o #4693 não mexeu. A cada abertura, o `showModal()` faz o navegador recalcular o estilo da página inteira (932 elementos, 107 ms num trace do celular).

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=page-transitions.e2e.ts E2E_TRANSITION_OUT=/tmp/page-transitions.jsonl
E2E_TRANSITION_LAUNCHES=1 E2E_TRANSITION_BUILD=nova pnpm exec playwright test --workers=1 -g "the time of"
node scripts/transition-report.ts /tmp/page-transitions.jsonl
```

- `E2E_TRANSITION_TRACE=1` grava o trace, para o trabalho dos quadros. Os tempos vêm só das aberturas sem ele.
- `E2E_TRANSITION_MOTION=reduce` pede menos movimento.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_TRANSITION_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.

## #4986 em 28/12

### Pular os cartões fora da tela: testado e retirado

Pôr [content-visibility automático](https://web.dev/articles/content-visibility) nos cartões fora da tela acelerou as reaberturas do menu, mas atrasou a primeira abertura no celular físico. A mudança saiu do código.

O teste rodou no Redmi Note 11 Pro com Chrome 159, numa página sintética local de 240 cartões, com 20 pares alternados em ABBA. O navegador pulou 161 cartões na candidata. Base e candidata trazem a mediana em ms do toque até o primeiro quadro da resposta. A última coluna conta só a partir do clique.

| Comando          | Base | Candidata | Diferença mediana por par | Pares em que a candidata foi mais lenta | Depois do clique |
| ---------------- | ---- | --------- | ------------------------- | --------------------------------------- | ---------------- |
| Abrir, primeira  | 536  | 656       | +123                      | 20 de 20                                | 214 → 341        |
| Fechar, primeira | 334  | 355       | +20                       | 19 de 20                                | 213 → 230        |
| Abrir, de novo   | 273  | 233       | −45                       | 1 de 20                                 | 154 → 117        |
| Fechar, de novo  | 321  | 302       | −15                       | 2 de 20                                 | 209 → 188        |

A causa do atraso não foi isolada. Quem tentar de novo precisa medir a primeira abertura num celular físico: a medição sintética abaixo mostrava ganho em todas as linhas e não previu a piora.

### A medição sintética que indicava ganho

O Início da fixture tem 27 cartões. Para medir uma página maior sem dados reais, repetimos o conteúdo das prateleiras no DOM até ter 12 fileiras de 20 cartões, cerca de 5.330 elementos. No mesmo documento, alternamos desenhar tudo e usar [content-visibility automático](https://web.dev/articles/content-visibility) nos cartões de filme. Foram duas rodadas de 12 aberturas e fechamentos por variante, com o mesmo diálogo mínimo. Cada célula traz a mediana em ms do trabalho síncrono até o navegador atualizar os estilos, com tudo desenhado → com a mudança.

| Ambiente         | Abrir 1   | Fechar 1  | Abrir 2   | Fechar 2  | Links fora do desenho | Altura nas duas variantes |
| ---------------- | --------- | --------- | --------- | --------- | --------------------- | ------------------------- |
| Desktop          | 44 → 25   | 45 → 24   | 51 → 16   | 47 → 16   | 142                   | 3.824 px                  |
| Celular simulado | 372 → 116 | 421 → 107 | 368 → 104 | 308 → 102 | 152                   | 4.093 px                  |

O PC tinha carga variável. O ganho apareceu nas duas rodadas e numa medição anterior mais rápida (celular simulado, abertura de 129 para 71 ms na segunda rodada). Na fixture original, um trace de reabertura passou de 937 para 701 elementos na principal atualização de estilo. Os clones medem o custo do navegador, sem eventos de React. Não provam a meta de 100 ms do toque até a resposta.

### Onde ainda demora

A experiência anterior na fixture pequena combinava pular os cartões com montar a folha fechada ao apertar. As duas mudanças foram descartadas. A montagem antecipada saiu porque não se separou o benefício dela e um gesto cancelado deixava a folha montada. As medianas abaixo em ms são dessa experiência, com quatro primeiras aberturas por versão pelo mouse e pelo toque, oito reaberturas e doze fechamentos. A rodada interrompida de teclado teve falhas de abertura do rosto na base. Não há veredito de 95% para a versão atual.

| Comando           | Mouse     | Toque simulado | O que falta                                                                                                            |
| ----------------- | --------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Cartão, primeira  | 115 → 118 | 544 → 479      | Baixar e iniciar a folha. No teclado, focar antes de apertar antecipa a carga e impede comparar com a abertura a frio. |
| Cartão, novamente | 82 → 75   | 185 → 117      | Tornar inerte o que continua visível e posicionar o diálogo.                                                           |
| Cartão, fechar    | 84 → 77   | 182 → 134      | Reativar o restante da página e devolver o foco.                                                                       |
| Rosto, primeira   | 210 → 200 | Sem menu       | Painel e rostos sob demanda. A base de teclado incompleta não permite concluir.                                        |
| Rosto, novamente  | 96 → 84   | Sem menu       | A pressão e o posicionamento ainda deixaram uma de oito acima de 100 ms com mouse.                                     |

Antes da hidratação, o script inicial marca o botão como ocupado e repete o clique quando o React assume. Outro comando cancela a espera. No Redmi, a mediana do toque antes da hidratação até a primeira resposta foi 351 ms na base, longe da meta de 100 ms. Recomendamos manter o carregamento por intenção por enquanto. A diferença entre primeira e segunda abertura inclui montagem e execução, então atribuí-la inteira aos 34 kB seria exagerar o ganho de baixá-los em todo Início. Mudar esse teto depende do Dono.

## #4986 · Experimento descartado de uma escuta por módulo

Em 29/12, comparamos a base `f045ec9` com uma versão em que todas as folhas compartilham o primeiro evento e a carga em andamento. Usamos Chrome sem janela, os componentes reais `CardMenu`, `FinderCard` e `ProfileMenu` em três fileiras de nove cartões sintéticos, com os estilos do site, perfis de rede e CPU do medidor e arquivos locais sem compressão. Os rostos vieram da memória. A página isolada já estava montada. Os números não estimam o Início inteiro nem um celular físico.

O [Stremio #1658](https://github.com/Stremio/stremio-web/pull/1658) estabilizou o callback que mudava em todos os cartões. Aqui, no primeiro comando, o React já atualizava só o menu do cartão escolhido e nenhum cartão ao abrir o rosto. O trabalho repetido estava no documento. Cada folha fechada examinava o mesmo botão e iniciava a mesma carga. Os ouvintes de captura por evento e as consultas ao botão caíram de 27 para 1. O navegador já juntava os downloads. As duas versões pediram três arquivos JS ao abrir o cartão e cinco ao abrir o rosto, além da entrada. O isolamento de fileiras do [Stremio #1668](https://github.com/Stremio/stremio-web/pull/1668) ficou de fora. No piloto de um par, a primeira abertura com toque passou de 722 para 725 ms e com mouse de 153 para 162 ms.

Dez pares alternados por entrada, com duas saídas por par. Cada célula mostra o p50 em ms da pressão ao primeiro quadro visível ou ao começo da saída, da base para a mudança, e quantas respostas da mudança vieram em até 100 ms. Focar no teclado já inicia a carga. Mouse e toque incluem 50 ms de pressão.

| Comando           | Toque simulado   | Mouse            | Teclado          |
| ----------------- | ---------------- | ---------------- | ---------------- |
| Cartão, primeira  | 731 → 747 · 0/10 | 148 → 153 · 0/10 | 158 → 164 · 0/10 |
| Cartão, novamente | 110 → 108 · 1/10 | 64 → 65 · 10/10  | 9 → 10 · 10/10   |
| Cartão, fechar    | 154 → 144 · 0/20 | 74 → 80 · 20/20  | 22 → 23 · 20/20  |
| Rosto, primeira   | Sem menu         | 263 → 267 · 0/10 | 272 → 275 · 0/10 |
| Rosto, novamente  | Sem menu         | 80 → 79 · 10/10  | 23 → 23 · 10/10  |
| Rosto, fechar     | Sem menu         | 72 → 72 · 20/20  | 15 → 15 · 20/20  |

O primeiro evento do cartão até a propagação no documento caiu de 9,6 para 2,3 ms no toque, de 1,2 para 0,4 ms no mouse e de 1,1 para 0,3 ms no teclado. No rosto, de 1,7 para 1,1 ms e de 2,0 para 0,8 ms, respectivamente. As medianas da primeira abertura pioraram em todas as entradas na rodada acima. A carga do PC chegou a 100% e a própria base variou de 693 a 872 ms no toque.

Na captura de rede da versão nova, o último módulo do cartão chegou 581 ms depois do toque e 126 ms depois da pressão do mouse. O do rosto chegou aos 240 ms com mouse. Ao reabrir no toque, só o `showModal()` levou 21 ms no p50. Continuam o custo de tornar a página inerte, o de reativá-la e o de devolver o foco. Antes da hidratação, o clique ainda espera o React e a carga da folha. Essa linha e a conferência física continuam abertas. Mantivemos a carga por intenção, os gestos e as transições.

Repetimos quatro pares em ordem inversa com o PC ocupado. O processamento do primeiro toque caiu de 14,8 para 4,0 ms e a abertura foi de 833 para 829 ms. No mouse, a primeira abertura do cartão foi de 161 para 165 ms e a do rosto de 276 para 278 ms. Um fechamento do cartão ficou em 102 ms, passando do limite em 1 de 8 na versão nova. No teclado, a primeira abertura foi de 158 para 159 ms no cartão e de 280 para 282 ms no rosto. Há menos trabalho por comando, sem evidência de ganho no tempo até aparecer.

### Nova tentativa e custo por etapa

Na revisão, uma folha que continuava montada depois de uma falha impedia a próxima de escutar o teclado e o toque. A correção separa a contagem de folhas da presença dos ouvintes. Os dois testes de navegação falharam antes e passaram depois.

Repetimos com Brotli nas três versões, em dez trios, invertendo a ordem a cada rodada. A base é a mesma de antes. A correção inclui a nova tentativa. O protótipo, só na fixture, tira a camada de diálogo do Base UI, mantém o mesmo elemento nativo e o CSS da folha e espera as opções para abri-la. Nenhum arquivo novo em repouso. Descartamos uma tentativa sem essa espera porque a folha podia aparecer antes das ações.

Cada célula de versão traz p50 / p95 / máximo em ms e, depois do ponto, quantos comandos passaram de 100 ms. São dez amostras por abertura e vinte por fechamento. As diferenças são da correção menos a base e do protótipo menos a correção, calculadas dentro de cada trio. Nessas colunas o ponto separa a quantidade de vezes em que o tempo caiu. Usamos o posto mais próximo por cima, por isso o p95 de dez amostras é o máximo. A carga do PC variou durante a coleta.

| Comando                  | Base                         | Correção                   | Diferença por par        | Protótipo                  | Diferença por par             |
| ------------------------ | ---------------------------- | -------------------------- | ------------------------ | -------------------------- | ----------------------------- |
| Cartão, toque, abrir     | 547,7 / 629,5 / 629,5 · 10   | 566,5 / 654,8 / 654,8 · 10 | 25,5 / 106,3 / 106,3 · 2 | 370,9 / 402,4 / 402,4 · 10 | -202,2 / -119,2 / -119,2 · 10 |
| Cartão, toque, reabrir   | 158,4 / 180,8 / 180,8 · 10   | 159,4 / 170,9 / 170,9 · 10 | -2,1 / 23,2 / 23,2 · 5   | 135,5 / 144,2 / 144,2 · 10 | -20,0 / 23,7 / 23,7 · 8       |
| Cartão, toque, fechar    | 205,9 / 242,0 / 246,7 · 20   | 193,2 / 256,0 / 267,1 · 20 | -7,8 / 32,5 / 39,6 · 13  | 172,4 / 199,5 / 209,0 · 20 | -42,8 / 4,4 / 23,7 · 18       |
| Cartão, mouse, abrir     | 117,1 / 125,1 / 125,1 · 9    | 113,2 / 119,6 / 119,6 · 10 | -2,8 / 10,6 / 10,6 · 7   | 90,9 / 102,4 / 102,4 · 1   | -25,0 / -10,4 / -10,4 · 10    |
| Cartão, mouse, reabrir   | 76,7 / 82,4 / 82,4 · 0       | 79,2 / 81,6 / 81,6 · 0     | -2,1 / 17,7 / 17,7 · 5   | 64,3 / 79,0 / 79,0 · 0     | -8,4 / 14,3 / 14,3 · 9        |
| Cartão, mouse, fechar    | 82,4 / 101,2 / 101,4 · 2     | 81,4 / 96,4 / 99,6 · 0     | -1,0 / 7,8 / 8,3 · 12    | 79,0 / 87,1 / 88,4 · 0     | -1,8 / 0,8 / 4,6 · 16         |
| Cartão, teclado, abrir   | 114,5 / 125,5 / 125,5 · 10   | 117,6 / 119,3 / 119,3 · 10 | 0,8 / 6,1 / 6,1 · 3      | 91,0 / 94,9 / 94,9 · 0     | -26,0 / -14,4 / -14,4 · 10    |
| Cartão, teclado, reabrir | 13,5 / 15,3 / 15,3 · 0       | 13,2 / 15,3 / 15,3 · 0     | -1,0 / 2,1 / 2,1 · 6     | 10,2 / 10,8 / 10,8 · 0     | -3,9 / -1,8 / -1,8 · 10       |
| Cartão, teclado, fechar  | 23,7 / 31,1 / 31,2 · 0       | 23,5 / 32,0 / 38,1 · 0     | 0,2 / 7,3 / 12,2 · 6     | 20,0 / 24,0 / 24,2 · 0     | -7,4 / 0,2 / 1,0 · 18         |
| Rosto, mouse, abrir      | 143,8 / 153,6 / 153,6 · 10   | 157,6 / 166,9 / 166,9 · 10 | 12,8 / 22,0 / 22,0 · 2   | 148,2 / 160,1 / 160,1 · 10 | -5,7 / 13,3 / 13,3 · 6        |
| Rosto, mouse, reabrir    | 94,1 / 97,2 / 97,2 · 0       | 94,5 / 96,2 / 96,2 · 0     | 0,6 / 4,9 / 4,9 · 3      | 93,7 / 96,2 / 96,2 · 0     | -1,1 / 22,7 / 22,7 · 6        |
| Rosto, mouse, fechar     | 72,4 / 74,2 / 85,8 · 0       | 71,5 / 85,5 / 87,8 · 0     | -0,4 / 13,0 / 15,9 · 10  | 71,2 / 84,5 / 84,8 · 0     | -3,8 / 13,1 / 14,7 · 10       |
| Rosto, teclado, abrir    | 146,9 / 1029,0 / 1029,0 · 10 | 152,2 / 163,9 / 163,9 · 10 | 8,9 / 21,5 / 21,5 · 4    | 145,4 / 168,1 / 168,1 · 10 | -7,7 / 26,1 / 26,1 · 8        |
| Rosto, teclado, reabrir  | 31,0 / 39,0 / 39,0 · 0       | 30,4 / 31,5 / 31,5 · 0     | -0,9 / 1,0 / 1,0 · 7     | 30,3 / 31,1 / 31,1 · 0     | -0,6 / 7,3 / 7,3 · 6          |
| Rosto, teclado, fechar   | 15,6 / 16,4 / 16,5 · 0       | 15,5 / 16,3 / 16,5 · 0     | -0,1 / 0,7 / 0,8 · 11    | 15,7 / 16,2 / 23,6 · 0     | 0,3 / 7,8 / 8,1 · 4           |

No toque, o processamento do primeiro evento caiu de 13,2 para 3,8 ms. Mesmo assim a primeira abertura demorou mais em oito dos dez pares. No rosto com mouse a mediana das diferenças foi de +12,8 ms. Não dá para atribuir ganho visual à correção. Mantivemos o caso extremo de 1.029 ms do rosto no teclado na base, em que o último arquivo chegou aos 108 ms. No protótipo, os 15 controles do cartão estavam presentes na primeira resposta, como nas outras versões. A abertura a frio foi mais rápida nos 30 pares do cartão contra a correção. O toque ainda passou de 100 ms em todos.

#### Do primeiro toque à pintura

Dois traces separados por versão, em ordem invertida, com a CPU do celular simulado. Os tempos abaixo são em ms. O atraso de entrada vem antes do início de `pointerdown`. A entrega dos arquivos, o clique e a primeira pintura são instantes a partir desse início. As outras linhas são durações, algumas sobrepostas.

| Etapa                                                                  | Correção          | Protótipo         |
| ---------------------------------------------------------------------- | ----------------- | ----------------- |
| Atraso de entrada                                                      | 86 / 23           | 12 / 13           |
| Clique                                                                 | 79 / 73           | 67 / 72           |
| Último arquivo entregue                                                | 310 / 308         | 208 / 201         |
| Avaliação dos módulos no V8                                            | 3,7 / 3,6         | 0,8 / 0,6         |
| Da última avaliação até chamar `showModal()`, incluindo React e espera | 119 / 73          | 21 / 20           |
| `showModal()`                                                          | 81 / 65           | 58 / 53           |
| Dentro dele, estilo com a página inerte e layout                       | 44 + 32 / 30 + 30 | 26 + 30 / 25 + 25 |
| Primeiro `Paint` depois de abrir                                       | 531 / 459         | 295 / 282         |

A espera pelos módulos domina a primeira abertura. O cartão passou de três arquivos com 27.956 bytes para dois com 7.702 bytes comprimidos. O arquivo compartilhado com os outros painéis saiu do caminho do cartão. Os números da fixture não representam a divisão de arquivos do site inteiro. O protótipo merece validação separada com diálogo aninhado, foco, leitor de tela, gesto de arrastar, Voltar e tamanho dos arquivos do site antes de mudar a primitiva compartilhada.

#### Antes da hidratação

Em outra prova, servimos o HTML capturado da fixture com o script inicial do site e liberamos a hidratação do React depois que o botão marcou a espera. A entrada JS já estava no navegador. Três tentativas por entrada e versão, 27 ao todo. Todas retiraram a marca e abriram a folha. Na base e na correção só o botão de fechar estava disponível no primeiro quadro nas 18 tentativas. O clique repetido pode encontrar o botão já focado e não antecipar a carga das opções. O protótipo mostrou os 15 controles nas nove tentativas, mas esperar por eles atrasou a primeira resposta no computador. Medianas da base, correção e protótipo em ms, respectivamente, de 538 / 718 / 724 no toque, 194 / 185 / 227 com mouse e 152 / 158 / 182 no teclado. Essa prova verifica a repetição do clique, sem reproduzir o carregamento inicial do site. Vale iniciar as duas cargas juntas no próprio comando de abrir, inclusive quando não houve um novo foco.

### #4986 · Opções e folha do cartão chegam juntas

Retiramos a mudança dos ouvintes compartilhados. O cartão agora carrega a folha nativa e as opções pelo mesmo import, inclusive quando o clique se repete depois da hidratação. Sem suporte a `showModal`, usa a folha anterior. Os outros diálogos continuam com o Base UI. A folha do cartão usa o mesmo cabeçalho, corpo, classes, arrasto e devolução de foco.

Comparamos diretamente com `f045ec9` na `FinderHome` do site, montada com 28 cartões de fixture e o menu do rosto, em Chrome sem janela. Compilamos só essa entrada com React Compiler e Brotli. Não é o build completo do site. Nenhum download extra em repouso. No primeiro comando do cartão, três arquivos com 27.985 bytes passaram a dois com 7.802 bytes. A primeira ação já estava na folha ao abrir. Contamos o primeiro quadro em que o centro do primeiro link recebia o toque, inclusive durante a animação. Para fechar, contamos o começo da saída. Os perfis e a pressão são os mesmos da rodada anterior.

Dez pares por entrada em ordem alternada, com duas saídas por par. Cada célula de tempo traz p50 / p95 / máximo em ms. A diferença é da versão nova menos a base em cada par. A última coluna conta as respostas acima de 100 ms na base e na nova.

| Comando          | Base            | Nova            | Diferença por par  | Acima de 100 ms |
| ---------------- | --------------- | --------------- | ------------------ | --------------- |
| Toque, abrir     | 465 / 551 / 551 | 308 / 388 / 388 | −157 / −130 / −130 | 10 → 10         |
| Toque, reabrir   | 146 / 190 / 190 | 125 / 169 / 169 | −14 / 13 / 13      | 10 → 10         |
| Toque, fechar    | 153 / 208 / 216 | 109 / 131 / 163 | −45 / −21 / 13     | 20 → 15         |
| Mouse, abrir     | 105 / 116 / 116 | 83 / 88 / 88    | −22 / −18 / −18    | 10 → 0          |
| Mouse, reabrir   | 74 / 88 / 88    | 70 / 74 / 74    | −5 / 6 / 6         | 0 → 0           |
| Mouse, fechar    | 80 / 89 / 96    | 65 / 78 / 79    | −11 / −3 / 0,4     | 0 → 0           |
| Teclado, abrir   | 104 / 120 / 120 | 80 / 87 / 87    | −25 / −21 / −21    | 10 → 0          |
| Teclado, reabrir | 12 / 20 / 20    | 8 / 11 / 11     | −4 / −1 / −1       | 0 → 0           |
| Teclado, fechar  | 23 / 31 / 31    | 6 / 12 / 12     | −15 / −10 / −8     | 0 → 0           |

A primeira ação chegou mais cedo nos 30 pares. A folha começou a aparecer em 438 → 280 ms no toque, 105 → 83 ms no mouse e 103 → 79 ms no teclado. O toque ainda paga a rede e o trabalho de tornar a página inerte. Ao reabrir, o foco ficou dentro da folha nas 30 tentativas da nova versão. Na base ficou no corpo do documento. Ao fechar, voltou ao botão nas duas versões. As capturas depois da transição foram idênticas em 390 e 1280 px.

No teste do clique antes da hidratação, com o HTML capturado e o mesmo script inicial, foram seis pares por entrada. Na base só Fechar estava na folha no primeiro quadro. Na versão nova os 15 controles estavam lá nas 18 aberturas. A tabela separa o começo da abertura do momento em que o primeiro link aceita a ação. A espera pela hidratação ainda leva todas as respostas úteis além de 100 ms.

| Entrada | Folha, p50 | Link, p50 | Link, p95 e máximo | Diferença por par, p50 |
| ------- | ---------- | --------- | ------------------ | ---------------------- |
| Toque   | 592 → 475  | 860 → 497 | 987 → 540          | −400                   |
| Mouse   | 184 → 161  | 485 → 161 | 494 → 193          | −323                   |
| Teclado | 124 → 100  | 427 → 101 | 439 → 119          | −319                   |

### Efeito sobre o menu do rosto

Na mesma página do Finder com 28 cartões e um perfil sintético, alternei a ordem de f045ec9 e 3834225e8 a cada par, em Chrome headless a 1280 px. Foram 20 pares por entrada, cada versão em um contexto novo. Abri, fechei, reabri e fechei pelo fundo ou com Escape. Contei desde a pressão do mouse (50 ms até soltar) ou do Enter logo após o foco. Medi o primeiro quadro visível, o primeiro em que o centro do botão do perfil aceitava o clique e o início da saída. O foco voltou ao rosto nos 80 fechamentos por teclado.

Em ms, cada trio mostra mediana, p95 e máximo por posto. A diferença é a da versão nova menos a base em cada par. Os dois fechamentos de cada ciclo dão 40 pares por entrada.

| Entrada e resposta                 | Base                  | Nova                  | Diferença por par | Acima de 100 ms |
| ---------------------------------- | --------------------- | --------------------- | ----------------- | --------------- |
| Mouse, abrir                       | 145,7 / 150,1 / 150,6 | 133,7 / 136,5 / 136,5 | −11,4 / 3,4 / 4,0 | 20 → 20         |
| Mouse, perfil utilizável           | 151,7 / 157,6 / 158,4 | 140,6 / 143,9 / 144,2 | −11,1 / 2,4 / 4,1 | 20 → 20         |
| Mouse, reabrir                     | 72,4 / 78,7 / 87,2    | 73,9 / 80,6 / 80,7    | 0,9 / 8,6 / 8,9   | 0 → 0           |
| Mouse, perfil utilizável de novo   | 72,4 / 78,8 / 87,2    | 73,9 / 80,7 / 80,9    | 1,0 / 8,7 / 8,9   | 0 → 0           |
| Mouse, fechar                      | 71,1 / 74,1 / 74,4    | 71,2 / 73,6 / 87,2    | −0,2 / 8,2 / 21,2 | 0 → 0           |
| Teclado, abrir                     | 144,8 / 149,6 / 150,2 | 133,1 / 136,1 / 138,3 | −10,5 / 1,0 / 1,3 | 20 → 20         |
| Teclado, perfil utilizável         | 152,8 / 156,6 / 157,2 | 140,3 / 144,4 / 146,3 | −11,1 / 1,5 / 1,9 | 20 → 20         |
| Teclado, reabrir                   | 22,5 / 22,9 / 23,5    | 22,4 / 23,0 / 23,5    | −0,1 / 1,0 / 1,1  | 0 → 0           |
| Teclado, perfil utilizável de novo | 22,6 / 22,9 / 23,6    | 22,5 / 23,1 / 23,5    | 0,0 / 1,0 / 1,0   | 0 → 0           |
| Teclado, fechar                    | 14,7 / 15,5 / 16,5    | 14,9 / 15,6 / 15,7    | 0,3 / 7,8 / 7,8   | 0 → 0           |

A pressão no rosto deixou de carregar o arquivo da folha do cartão (4.745 bytes a menos nessa requisição, de cinco arquivos para quatro). O perfil ficou utilizável mais cedo em 16 dos 20 pares com mouse e 17 com teclado. A primeira abertura ainda perdeu a meta em todos os pares. A reabertura com mouse piorou 1 ms na mediana pareada e o pior fechamento passou de 74,4 para 87,2 ms. Não houve perdas novas da meta.

O teste de sobreposição encaixa a folha real de episódio no espaço de episódios do cartão. Hoje a escolha em Continuar acontece na própria folha. A composição testa a compatibilidade das duas folhas. No Chrome em 412 e 1280 px, o primeiro Escape fechou só a de episódio, devolveu o foco ao botão interno e manteve a rolagem travada. O segundo devolveu o foco ao cartão e restaurou a rolagem. Faltam a medida no celular físico e o peso do build completo.
