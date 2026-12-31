---
name: Finder
description: Recomendação de filmes para ver junto, desenhada como a sala de cinema: as poltronas são os filtros, a luz do corredor é o que o app acha do filme, e a sala escurece quando uma folha sobe.
colors:
  canvas: '#f6f3f4'
  raised: '#ffffff'
  sunken: '#ece6e9'
  lifted: '#ffffff'
  fg: '#1a1216'
  fg-2: '#5e5259'
  line: '#ddd4d9'
  line-strong: '#8a7c84'
  brand: '#a80f3a'
  on-brand: '#ffffff'
  brand-ink: '#a80f3a'
  brand-tint: '#f8e3e9'
  logo-front: '#a80f3a'
  logo-fold: '#d42855'
  logo-shade: '#130c10'
  mark: '#f0a020'
  on-mark: '#1a1216'
  mark-ink: '#875000'
  excluded: '#1a1216'
  on-excluded: '#f6f3f4'
  error: '#a83a0a'
  ok: '#1c7a46'
  scrim: 'rgb(19 12 16 / 0.62)'
  swipe-no: '#c22d2d'
  on-swipe-no: '#ffffff'
  swipe-yes: '#1c7a46'
  on-swipe-yes: '#ffffff'
  swipe-like: '#2259b8'
  on-swipe-like: '#ffffff'
  swipe-dislike: '#b85c00'
  on-swipe-dislike: '#ffffff'
  on-person: '#ffffff'
  person-1: '#2c62c4'
  person-2: '#1b7a50'
  person-3: '#a63d8d'
  person-4: '#8a5a2b'
  person-5: '#6650c4'
  person-6: '#0b7676'
  classind-l: '#0c9447'
  classind-10: '#0f7dc2'
  classind-12: '#f8c411'
  classind-14: '#e67824'
  classind-16: '#db2827'
  classind-18: '#1d1815'
  on-classind: '#ffffff'
  on-classind-light: '#1a1216'
  logo-plate: '#ddd7da'
  logo-edge: '#130c10'
  dark-canvas: '#130c10'
  dark-raised: '#1d151a'
  dark-sunken: '#2a1f25'
  dark-lifted: '#46363f'
  dark-fg: '#f6eff2'
  dark-fg-2: '#b9abb2'
  dark-line: '#382a32'
  dark-line-strong: '#7e6d76'
  dark-brand: '#d42855'
  dark-on-brand: '#ffffff'
  dark-brand-ink: '#ff6f91'
  dark-brand-tint: '#3a1724'
  dark-mark: '#ffb547'
  dark-on-mark: '#130c10'
  dark-mark-ink: '#ffb547'
  dark-excluded: '#f6eff2'
  dark-on-excluded: '#130c10'
  dark-error: '#ff8a5c'
  dark-ok: '#6fd39a'
  dark-scrim: 'rgb(0 0 0 / 0.7)'
  dark-swipe-no: '#ff7a6e'
  dark-on-swipe-no: '#130c10'
  dark-swipe-yes: '#6fd39a'
  dark-on-swipe-yes: '#130c10'
  dark-swipe-like: '#7fb2ff'
  dark-on-swipe-like: '#130c10'
  dark-swipe-dislike: '#f59a3c'
  dark-on-swipe-dislike: '#130c10'
  dark-on-person: '#130c10'
  dark-person-1: '#6c9cf0'
  dark-person-2: '#4cbf8a'
  dark-person-3: '#e07ccb'
  dark-person-4: '#d0a06a'
  dark-person-5: '#a593f5'
  dark-person-6: '#3fc1c1'
typography:
  display:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '34px'
    fontWeight: 800
    fontStretch: 'condensed'
    lineHeight: 1.04
    letterSpacing: '-0.01em'
  display-wide:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '48px'
    fontWeight: 800
    fontStretch: 'condensed'
    lineHeight: 1.02
    letterSpacing: '-0.01em'
  title-l:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '26px'
    fontWeight: 760
    fontStretch: 'semi-condensed'
    lineHeight: 1.1
  title-m:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '20px'
    fontWeight: 700
    lineHeight: 1.2
  title-s:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '16px'
    fontWeight: 650
    lineHeight: 1.25
  body-l:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '17px'
    fontWeight: 400
    lineHeight: 1.5
  body-m:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: 1.45
  control-m:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '15px'
    fontWeight: 620
    lineHeight: 1.1
  control-s:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '14px'
    fontWeight: 580
    lineHeight: 1.1
  caption:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '12.5px'
    fontWeight: 500
    lineHeight: 1.3
  overline:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '11.5px'
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: '0.04em'
  tab-label:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '11.5px'
    fontWeight: 600
    lineHeight: 1.2
  poster-title:
    fontFamily: 'Archivo, system-ui, sans-serif'
    fontSize: '15px'
    fontWeight: 780
    fontStretch: 'condensed'
    lineHeight: 1.05
rounded:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '20px'
  seat: '12px 12px 5px 5px'
spacing:
  gutter: '16px'
  gutter-wide: '48px'
  section: '32px'
  group: '12px'
  control: '44px'
  control-lg: '52px'
  tab-bar: '57px'
  tab-room: '{spacing.tab-bar} + {spacing.section} + env(safe-area-inset-bottom)'
motion:
  ease-house: 'cubic-bezier(0.16, 1, 0.3, 1)'
  state: '120ms'
  sheet: '200ms'
components:
  tri-chip:
    minHeight: '44px'
    rounded: '{rounded.seat}'
    free: 'contorno line-strong, texto fg'
    included: 'contorno brand sobre brand-tint, texto fg, ✓'
    excluded: 'excluded, texto on-excluded riscado, ⊘'
  button-primary:
    backgroundColor: '{colors.brand}'
    textColor: '{colors.on-brand}'
    rounded: '{rounded.md}'
    height: '{spacing.control}'
    heightLarge: '{spacing.control-lg}'
  tab-bar:
    height: '{spacing.tab-bar}'
    heightWide: '64px'
    current: '{colors.brand-ink}'
---

<!-- O mundo do app desde o redesenho do mapa #985 (#986, ADR 0013). O código está em frontend/src/ui/ds/ (tokens em ds/tokens.css) e as histórias na seção "Design system" do Storybook. Quando este arquivo e ds/tokens.css divergirem, acerte um pelo outro. -->

# Design System: Finder

## Overview

**Creative North Star: "Sala de cinema"**

O Finder é a sala onde a turma vai ver o filme. Escolher é sentar: cada filtro é uma poltrona, livre, sua ou ocupada. O vermelho é o veludo da poltrona e marca o que você escolheu; o âmbar é a luz do corredor e marca o que o app acha do filme (a nota prevista, a Escolha do app). Quando uma folha sobe, as luzes da sala baixam atrás dela.

O claro é o saguão numa matinê; o escuro é a sala com as luzes apagadas, onde o app mais se usa (no sofá, à noite). Os mesmos papéis nos dois.

As telas de assistir (`/perfis` inteiro, do login da Casa ao PIN, menos os Ajustes, o catálogo e o player, no site, no celular e na TV) ficam sempre na sala escura, qualquer que seja o tema do aparelho. O app nativo lê os mesmos tokens, gerados a partir de `tokens.css` por `packages/finder/theme-resources.ts`: as telas em React Native usam as mesmas classes do Tailwind do site pelo uniwind (`uniwind-theme.gen.css`, ADR 0016), o código que precisa de um número lê `theme.ts` e o Kotlin lê `res/values/finder_theme.xml`; o `theme.test.ts` confere que os três estão em dia (#1949, #2150). As peças do celular e da TV são do React Native Reusables (o shadcn do React Native, #2748), como as do site são do shadcn (#2747): `pnpm --filter @filmes/finder ui:add <peça>` as traz para `packages/finder/ui/`, e cada uma é redesenhada na Sala de cinema antes de entrar. As variáveis do shadcn (`--primary`, `--border`, `--input`, `--radius`…) vêm dos tokens por um mapa só, `packages/finder/shadcn-tokens.ts`, que vale para o site e o app: `primary` é o veludo, `input` o contorno `line-strong` do botão secundário, `border` a `line`, e o raio é o `md`, 12. Um menu é o DropdownMenu (uma folha no celular, um painel no meio da TV), uma pergunta que a tela espera é o AlertDialog (telas antigas ainda usam o `Alert.alert` do sistema), um campo é o Input, e as Abas, os grupos de uma escolha (Todos · Filmes · Séries · Anime, a qualidade do download), o Switch, o Checkbox, o Badge, o Avatar, o Separator e o Skeleton são as peças do RNR, desenhadas como os botões do site. Toda página abaixo de uma aba usa as partes de `packages/finder/page-parts.tsx` (#2804): a volta em cima do título (`BackLink`, “‹ Você”), um `PageTitle` (**display**), `SectionTitle` (**title-m**) em cada parte e `ListRow` na linha que abre outra tela (56px, em raised, com a seta ›; a que abre ali mesmo, como em Administrar, leva ⌄, virada enquanto está aberta). Os chips do Explorar e o Filtros têm a forma da poltrona (`size="seat"` do Button e do ToggleGroup), numa fileira só que rola, também na TV (#2807). As palavras de um botão ficam no centro e as de uma `ListRow`, à esquerda. O anel de foco da TV fica por fora do desenho do botão, que assim se alinha com o campo e o título. Um campo é o `TextField`: na TV, uma escolha com a cara do campo, que o controle alcança e que abre o teclado.

Por baixo da sala, o Finder é uma ferramenta: abas embaixo, uma busca, chips, cards e folhas que qualquer um usa com uma mão, sem aprender nada. A sala fica nas bordas (a forma da poltrona, a cor do veludo, a luz que baixa), nunca no lugar da informação. O pôster continua sendo a imagem do produto.

Recusa o cinema de enfeite: rolo de filme, claquete, pipoca, letreiro de neon, grão de película, cortina de veludo desenhada. A sala aparece em três decisões (forma, cor, luz), não em ilustração.

Celular primeiro, a 390×844. A partir de 900px, as abas sobem para o topo e o Filtros vira uma caixa no meio.

**Key Characteristics:**

- Um vermelho e um âmbar, cada um com um papel. Nenhuma outra cor de destaque, fora as exceções escritas em Colors (os lados do swipe, as Pessoas, a Classificação indicativa).
- Archivo (variável no peso e na largura) para tudo: a largura estreita faz os títulos, a normal o que se lê.
- Filtros de três estados, desenhados como poltronas: incluir, excluir, nada.
- Chapado: profundidade por tom e por fio de 1px, nunca por sombra.
- Carregando tem a forma da peça. Spinner, só no player, sobre um filme que fica na tela.
- Claro e escuro desde o primeiro componente.

## Colors

Neutros quentes, puxados para o vinho, fazem a sala. Dois tons têm papel; o resto é neutro.

### Legendas do vídeo

A legenda começa em amarelo-alaranjado (`#ffb52e`) com contorno preto. A Pessoa escolhe a cor do texto, da borda e do fundo entre as prontas (texto: laranja, branca, `#ffeb3b`, `#4dd0e1` e `#8bc34a`; borda e fundo: preta, `#424242`, `#0d2b52` e branca) ou qualquer outra. São dados do Perfil de reprodução, em `packages/finder/subtitle-appearance.ts`, e valem só sobre o vídeo, nos dois temas. Toda cor pronta se lê em cena clara e em cena escura (3:1, com a borda ou o fundo); uma combinação que some numa delas ganha um aviso (#3944).

### Primary

- **Veludo** (brand; dark-brand): a ação principal da tela (um botão por tela), o "Ver N filmes" da folha. Texto em on-brand (branco): 7,5:1 no claro, 5,0:1 no escuro. No escolhido (`button-class.ts`) e no chip incluído, só o contorno, em volta do veludo claro (#1350).
- **Marca** (logo-front, logo-fold, logo-shade): só o F do Finder (`ds/logo.tsx`), igual no claro e no escuro; o nome ao lado dele vai em fg.
- **Veludo como texto** (brand-ink; dark-brand-ink): link, "Limpar", a aba atual escrita. No escuro sobe para rosa claro para ler sobre a sala.
- **Veludo claro** (brand-tint): o fundo do que está escolhido sem ser a ação: todo escolhido (`button-class.ts`), com o contorno de veludo e o texto em fg (15:1 no claro, 13:1 no escuro), o botão Filtros com filtros ligados (também com o contorno e o texto em fg), a aba atual no topo.

### Secondary

- **Luz do corredor** (mark; dark-mark): o que o app pensa do filme. O selo "Escolha do app", "novo". Texto em on-mark.
- **Luz como texto** (mark-ink): a nota prevista, com a estrela na mesma luz ("★ 4,5 pra você"): a cor e o "pra você" a separam da nota dela, que tem a estrela em veludo. Nunca em botão nem em link.

### Neutral

- **Sala** (canvas): o fundo da página.
- **Elevado** (raised): a folha, a barra de abas, o card, o aviso.
- **Afundado** (sunken): o campo, o trilho do segmentado, o esqueleto, a capa sem imagem.
- **Erguido** (lifted): o segmento escolhido, erguido do trilho afundado. Branco no claro, um tom acima no escuro.
- **Texto** (fg) e **texto 2** (fg-2): o texto e o que o explica (legenda, contagem, dica).
- **Fio** (line) separa; **fio forte** (line-strong) desenha o que precisa ser visto e não é texto (a poltrona livre, a borda do botão secundário), a 3:1 ou mais.
- **Ocupado** (excluded): a poltrona ocupada, o chip excluído. É o texto do tema virado ao avesso.
- **Erro** e **ok**: só mensagem de campo, aviso e o botão danger. Nunca decoração. O erro é tijolo, um vermelhão longe do carmim do veludo, para Excluir nunca parecer a ação principal (#1231).
- **Luz baixa** (scrim): atrás da folha.

### Os quatro lados do swipe

Só o swipe da votação as usa, no site (#1340) e no app (#3313): enquanto o cartão vai para um lado, a tela inteira toma a cor dele, mais forte quanto mais longe, e o carimbo no cartão a veste, com o texto em `on-swipe-*` a 4,5:1 ou mais. **Não** (swipe-no) vermelho, **Sim** (swipe-yes) verde, **Vi e gostei** (swipe-like) azul, **Vi e não gostei** (swipe-dislike) âmbar. A cor nunca diz sozinha: o carimbo escreve o Voto. Fora do swipe, elas não aparecem.

Verde, vermelho, azul e âmbar valem só aqui (#1340, #1415), porque cada lado precisa de uma cor que não se confunda com as outras três num relance, e nem o veludo nem a luz do corredor podem ser um Voto. O treino usa as mesmas cores, o carimbo e os botões do swipe. Os pontos indicam o passo e Pular fica sempre à vista. Depois de dois erros o cartão demonstra o gesto uma vez, com uma indicação fixa para quem reduz o movimento.

No app, a votação ocupa a tela inteira do celular: o cabeçalho em cima, os quatro botões redondos no pé e o pôster no espaço entre eles, com o título, o ano e a duração sobre um degradê que chega ao tom da tela. O pôster perde até 6% de cada lado para não deixar uma faixa vazia num celular alto. O desenho do ícone, e não o alvo de 44px, encosta na margem.

### As cores das Pessoas

Seis cores (`person-1` a `person-6`, com a inicial em `on-person`), uma por Pessoa, a mesma no Avatar, no Cartaz e nos gráficos do grupo. A cor vem sempre com a inicial ou o nome ao lado. Um gráfico de uma Pessoa só usa fg-2: o veludo é o que ela escolheu. Num gráfico em que se escolhe uma parte (`ds/tap-chart.tsx`, #3193), as barras são line-strong e a escolhida é brand-ink, com o número em cima e o nome em negrito; o alvo é a coluna inteira. Com várias Pessoas (#3196), cada uma tem uma barra na cor dela, lado a lado (`ds/person-fill.ts`); o lugar escolhido ganha o fundo brand-tint, e embaixo ficam o Avatar, o nome e o valor de cada uma. O progresso de uma lista é um anel (`ds/progress-ring.tsx`, #3194): o arco em brand-ink sobre line, a contagem dentro e o total ao lado do nome, que dizem o mesmo sem a cor. Nas listas, a barra da linha aberta é brand-ink e as outras, line-strong. Na linha de cada mês (`ds/trend-line.tsx`, #3494), Filmes é um traço cheio em fg e Séries, tracejado em fg-2; o mês escolhido é brand-ink, com os números escritos em cima, e se escolhe tocando no desenho ou pela régua embaixo dele.

### A Classificação indicativa

O selo da Ficha (`film-details.tsx`) usa as cores oficiais (`classind-l` a `classind-18`), iguais nos dois temas, com o número em `on-classind` ou `on-classind-light`.

### Named Rules

- **The Two Lights Rule.** Vermelho é o que você escolheu ou vai fazer. Âmbar é o que o app acha. Uma tela que pinta outra coisa de vermelho ou âmbar está mentindo sobre quem decidiu. A exceção é a barra de progresso do player e do controle da TV, na luz do corredor por decisão do Dono (#2052).
- **The Swipe Exception.** Os quatro lados do swipe (swipe-no, swipe-yes, swipe-like, swipe-dislike) aparecem só no swipe e no tutorial dele. Fora delas, das cores das Pessoas e do selo da Classificação indicativa, toda cor é um neutro, o veludo, a luz do corredor ou erro/ok.
- **The One Velvet Rule.** Um botão vermelho cheio por tela (ou por folha). O resto é secundário ou quieto; o escolhido é contorno de veludo sobre o veludo claro, nunca cheio, e o botão desligado é neutro (sunken, texto fg-2), nunca um veludo apagado (#1350).

## Typography

**Archivo**, da Omnibus-Type, variável no peso (100 a 900) e na largura (62% a 125%), servida da origem do app (`frontend/src/fonts/archivo-latin-var.woff2`, OFL). Uma família só, fora o que a máquina escreve ou lê (um log, um arquivo, um comando), em `font-mono`: a hierarquia vem da largura e do tamanho, não de uma segunda fonte. A largura estreita (`font-stretch: condensed`) faz o título do filme e da página, que cabe em duas linhas a 390px; a normal faz o texto, o controle e o número.

### Hierarchy

- **display** 34/1,04, 800, estreita: o título da página e do filme no celular. **display-wide** 48 a partir de 900px.
- **title-l** 26, 760, semiestreita: o número grande (a nota no cabeçalho do filme, o número de um `StatTile`).
- **title-m** 20, 700: título de folha e de seção.
- **title-s** 16, 650: título de grupo de filtro, título de card no estado vazio.
- **body-l** 17/1,5 e **body-m** 15/1,45: o texto que se lê (sinopse, Evidência, aviso).
- **control-m** 15, 620 e **control-s** 14, 580: botão, chip, campo, segmento.
- **caption** 12,5: ano, duração, contagem. **overline** 11,5, 650, com espaço: o rótulo em cima do número ("IMDB", "PRA VOCÊ").
- **tab-label** 11,5, 600: o nome da aba embaixo do ícone.
- **poster-title** 15, 780, estreita: o título escrito na capa sem imagem.

Números em algarismos tabulares. Nenhum texto abaixo de 11,5px.

### Named Rules

- **The Width Rule.** Hierarquia por largura e tamanho, nunca por outra família. Título estreito, texto normal.

## Layout

Celular primeiro, 390×844. O ritmo é um só, com um token para cada distância, nos três clientes (`gap-section`, `px-gutter`; em código do app, `theme.spacing.section`; no Kotlin, `finder_space_section`):

| Token         | Valor | Onde                                                                                               |
| ------------- | ----- | -------------------------------------------------------------------------------------------------- |
| `gutter`      | 16px  | A margem da página no celular e na coluna do site. Todo bloco começa e termina nela.               |
| `gutter-wide` | 48px  | A margem da TV e, a partir de 900px, das páginas da Casa que vão de ponta a ponta.                 |
| `section`     | 32px  | Entre duas seções da página e entre a última delas e a barra de abas.                              |
| `group`       | 12px  | Dentro de uma seção: do título ao que ele nomeia, e entre os cards de uma fileira.                 |
| `control`     | 44px  | A altura de um botão ou chip e o menor alvo de toque de tudo: aba, botão de ícone, botão do aviso. |
| `control-lg`  | 52px  | A ação grande da página, na largura toda (`size="lg"`), e o campo do app.                          |

- **The One Gap Rule.** A distância entre seções vem do `gap-section` do contêiner; a seção não traz margem nem respiro embaixo. O que só dá lugar ao anel de foco ou a um alvo de 44px é compensado com margem negativa e não entra na conta.
- **The One Clearance Rule.** O fim da página é da casca: `AppShell`, `OutsideShell` e a página sem rede no site (`tab-room` com as abas, `section` sem elas), `pageRoom` e o Início no app. A página não põe `pb-*` própria. No site, o "Relatar problema" da casca fecha a página, e a folga vem depois dele.
- Na margem, o que rola de lado sai dela (`-mx-gutter px-gutter`) e o primeiro item continua alinhado com o título.
- A TV tem um menu só, o mesmo em toda página da casca (`tv-shell.tsx`, #3327): fechado em todas, só com os ícones (95px, a pelo menos 48px da borda, onde nenhuma TV corta a imagem, #4147), e aberto por cima da página, com os nomes (279px), enquanto o foco está nele (#3552). A página começa ao lado do menu fechado e não se mexe quando ele abre; o Início com títulos passa por baixo dele. As páginas trocam uma por vez.
- O Início da TV é a exceção à margem: os cards ficam ao lado do trilho recolhido, e o anel de foco sai para fora da linha do título.

As telas entram no `section` com o redesenho de cada uma (mapa #2937). Já estão nele: Início, Explorar, Filtros, Você, Ajustes, Sobre o Finder, Contar como foi, Diário, Perfil, Amigos no site, a Casa, Meu gosto, a página do filme e da série e toda tela do `Screen`.

A partir de 900px, as abas sobem para uma barra no topo e o Filtros vira uma caixa no meio, com a página visível atrás.

### A largura do computador

Abaixo de 900px a página é uma coluna de 720px. A partir daí, a página e a barra dividem uma coluna só, `max-w-wide`: 84% da janela, entre 1040 e 1440px. O título começa na borda esquerda da marca, em toda página. O que enche essa coluna é escolhido uma vez, em `ds/page-title.ts`:

- **`BESIDE`** (`<Screen beside>`): do que a página trata num terço à esquerda, e o conteúdo ao lado. Serve para o menu, o formulário, a lista de linhas e a página de texto. O lado esquerdo fica à vista (`STAYS`), e o conteúdo começa na altura do título (`LEVEL`).
- **`COLUMNS`** (`<Halves>`): duas metades de seções inteiras. Lê-se uma e depois a outra, e a seção que abre não empurra a do lado.
- **`CARDS`, `POSTERS` e `poster-grid`**: a grade ganha colunas e o pôster mantém o tamanho.
- **O texto corrido** para em 65ch, ou em `max-w-page` numa seção inteira, mesmo com espaço à direita.

- **The Useful Half Rule.** A segunda coluna recebe algo que a página já tinha embaixo, atrás de um menu ou fora de vista. `e2e/desktop-width.e2e.ts` mede cada página a 1440 e a 1920px: página nova com aba entra na lista dele.
- Ficam em 720px a página perdida, o Trakt e as que o convidado abre por um link: cada uma é um painel só.

## Elevation & Depth

Chapado. A folha e o card se separam por tom (canvas, raised, sunken) e por fio de 1px. A folha flutua sobre a sala escurecida (scrim), não sobre uma sombra.

### Named Rules

- **The No Shadow Rule.** Nenhuma sombra com desfoque, deslocada ou gradiente (a lint `cohesion/no-shadow` vale para `ds/` também). O fundo do cabeçalho do filme se apaga na sala: no celular, antes de o título começar; na página larga e na TV, à esquerda, sob as palavras, e no pé (#2948); a tela de pausa do player põe o texto num gradiente que vem da esquerda e deixa a imagem à vista (#2050); o tempo nas Estatísticas fica sobre os pôsteres dela, que escurecem até raised no pé (`wall-shade`, #3193); o destaque do Início escurece a imagem sob as palavras e os botões, na base do pôster no celular e à esquerda no desktop (#2937, D4 e D5), e o cartão em foco do Início da TV, no pé, sob o título (#3955); e os controles do player ficam sobre uma faixa escura no alto e outra no pé, com o meio da imagem limpo (#2052). Os dois do player ficam em `finder-player.css`. A trilha do segmentado que rola de lado apaga, por máscara, a borda que esconde mais opções (#1098): some o conteúdo, não muda o tom.

## Shapes

- **xs** 4px: o selo na capa. **sm** 8px: a capa pequena de uma linha. **md** 12px: a capa, botão, campo, segmentado, aviso, nota. **lg** 20px: o topo da folha.
- **seat** 12px em cima e 5px embaixo: o chip de três estados, o botão Filtros e os chips da faixa. É a poltrona: o encosto redondo, o assento reto. Só os chips de filtro e os de O que assistir? têm essa forma, com os do que contar, do ano e de qual lista nas Estatísticas (#3193, #3194).

## Motion

Uma curva (`ease-house`, cubic-bezier(0.16, 1, 0.3, 1)) e duas durações: **state** 120ms (mudança de estado de chip e botão) e **sheet** 200ms (a folha sobe ou entra pela direita, e a sala escurece atrás dela no mesmo tempo). O único momento desenhado é a folha: ela sobe enquanto as luzes baixam, e as duas coisas voltam ao fechar. Dentro de uma folha ou de um diálogo, o que se escolhe muda na hora, sem transição (**state** vale 0 ali). O diálogo pequeno de confirmação aparece de uma vez. O aviso desliza 8px e aparece. O esqueleto pulsa devagar (1,4s). Um gráfico que chega à tela cresce uma vez em 400ms, na mesma curva, no site e no app: as barras sobem da base e o anel dá a volta; com menos movimento, aparece pronto.

O swipe (`ui/vote-sides.ts`) é o outro momento: o cartão segue o dedo e, ao votar, voa para o lado do Voto, girando, com a cor do lado e o carimbo; o botão daquele lado cresce e acende. Uma vibração curta, onde o navegador deixa, marca o ponto em que soltar vota.

Na TV, uma página se dissolve na seguinte (#3958): a que ela deixou some em 250ms por cima da nova, que já está inteira embaixo, e uma imagem que ainda não estava na memória termina de aparecer aos 400ms, depois das palavras. Uma seta corta o movimento.

No Início da TV, um passo leva 250ms na curva da casa (#3957). Para cima e Para baixo trazem a fileira para o alto da página. Para os lados, os pôsteres deslizam ao lado do cartão aberto, que fica no mesmo lugar. As palavras mudam na hora e a nova imagem aparece sobre a anterior. Ao mudar de fileira, a imagem aparece assim que chega.

Outra seta interrompe o movimento. Dois toques rápidos abrem um cartão por vez, mesmo a menos de 250ms um do outro. Nesse intervalo, os pôsteres pulam direto para a nova posição. Se a seta fica pressionada, o primeiro passo abre o cartão. A partir da primeira repetição, a fileira acompanha o foco sem abrir os cartões do caminho. Ao soltar a seta, o cartão em foco abre na hora (#3963, #4316). Com as animações do sistema desligadas, as trocas são imediatas.

Com `prefers-reduced-motion`, nada se move: a folha aparece, a página da TV troca de uma vez, o Início dela também, o esqueleto fica parado, o cartão do swipe não gira nem voa (a cor e o carimbo ficam) e os spinners do player ficam parados.

## Components

As peças moram em `frontend/src/ui/ds/`, com a história na seção "Design system" do Storybook, que roda o axe e o teste de alvo de 44px no claro e no escuro.

As primitivas da web vêm do shadcn (#2747): a CLI (`pnpm --filter frontend shadcn add <componente>`) as gera em `frontend/src/ui/shadcn/`, sobre o Base UI, e lá elas são redesenhadas com os tokens da sala (`ds/tokens.css`), nunca com os do shadcn (`primary`, `ring`, `muted`). As peças de `ds/` são o produto montado sobre elas e guardam as props de sempre, então uma tela não muda quando a peça de baixo muda. O app em React Native não usa o shadcn: as peças dele são do React Native Reusables, em `packages/finder/ui/`, com os mesmos tokens (ADR 0016). O que só abre num toque chega quando a página precisa: o Dialog do Base UI, embaixo da folha, carrega na primeira vez que uma folha abre (ou no primeiro toque num botão da página), e o RadioGroup do segmentado com o primeiro que a página desenha, com o esqueleto no lugar enquanto isso (ADR 0013).

### Marca do Finder (`logo.tsx`)

O F é uma fita dobrada em dois tons de veludo. A frente usa o veludo da sala escura e a haste usa o do saguão. As dobras se distinguem pelo tom, mesmo a 16px. Em `Logo`, a variante padrão (`wordmark`) usa o F dobrado como primeira letra de Finder, seguido de “inder” em Archivo estreita 800 na cor de texto do tema. Use `mark` para o F sozinho nos ícones e `bar` nas barras. A barra mostra só o F em telas com menos de 400 px CSS e o nome completo a partir de 400 px CSS. No menu da TV, a mesma marca com o nome fica presa no topo, na borda da área segura, fora da coluna centrada dos itens, cortada depois do F enquanto o menu está fechado (#3263).

O desenho original é `frontend/public/brand/mark.svg`. Depois de editar a fita, rode `pnpm --filter frontend brand` para gerar a marca com o nome, o ICO, os ícones de instalação e as artes da TV.

### Chip de três estados (assinatura): `chip.tsx`

A poltrona. Livre: contorno em line-strong, texto fg. Sua (incluído): contorno de veludo sobre o veludo claro, ✓, texto fg (#1350). Ocupada (excluído): excluded cheio, ⊘, texto riscado. Um toque inclui, o segundo exclui, o terceiro solta. O filtro que não exclui (Lançamentos, Chegou) só liga e desliga. Num filtro de um valor só (Nota mínima, Votos, Classificação até), o segundo toque vira o limite ao contrário, e o chip na fileira o escreve: "Menos de 10 mil votos", "Acima de 12 anos" (#3173, #3175). O chip do Já vi gira por "Já vi", "Não vi" e desligado, e os dois primeiros aparecem como incluídos (#3173). O leitor de tela ouve o rótulo com ", incluído" ou ", excluído" (`stateWord`), nunca só a cor. O chip não leva contagem: a única conta é a do botão da folha, que conta a seleção (#1040). O passo de cada toque está em `packages/finder/filter-cycle.ts`, um só para o site, o celular e a TV.

### Folha: `sheet.tsx`

O Sheet do shadcn (`shadcn/sheet.tsx`, sobre o Dialog do Base UI), com o `<dialog>` nativo como janela. É a única folha do app: a do filme (no swipe e na Galeria), Indicar, Surpreenda-me, Sair sem salvar e as outras. No celular ela sobe de baixo e nunca passa de 85% da tela, com a alça no topo; a folha de filtros pode tomar a tela inteira. Durante a reprodução, Abrir página expande a ficha do filme ou da série até ocupar a tela inteira em qualquer largura (`page`). A URL passa a ser a do título. Voltar restaura a ficha com o mesmo vídeo e a mesma posição. Fecha pelo X, que fica à vista enquanto o conteúdo rola, por um toque fora dela, arrastando a alça ou o topo para baixo e pelo Esc ou pelo Voltar do celular. O foco fica nela e volta para o que a abriu, e a página atrás não rola. O que se faz com o filme vai no fim da rolagem, nunca numa barra presa por cima (#1342). Os tamanhos: `auto` (a altura do conteúdo), `tall` (os 85%), `full`, `center` (no celular, `tall`; a partir de 900px, uma caixa no meio) e `page`. Cabeçalho com Fechar (44px), título e uma ação; o pé, quando há, é fixo, acima da área segura. Uma frase do que a folha faz (`description`) abre o corpo e é a descrição do diálogo para o leitor de tela.

### Filtros: `filter-panel.tsx` e, no app, `packages/finder/filter-screens.tsx`

Tela cheia no celular, uma caixa de 720px no meio a partir de 900px. O que aparece, em que ordem e em que linha vem de `packages/finder/filter-layout.ts`, um só para os clientes; o que uma página mostra, de `filter-page.ts`, ao lado.

- **Topo.** Fechar, o título e "Limpar", sempre à vista; sem nada ligado, "Limpar" fica desligado.
- **Principais, abertos.** Tipo, Já vi, Gênero, Clima, Nota do IMDb, Ano e Onde assistir, cada um com o título e uma linha só de chips, que rola para o lado; a partir de 900px, até duas linhas. O Já vi é um controle segmentado, "Tanto faz · Já vi · Não vi".
- **"Ver todos ›"**, à direita do título, só onde a linha esconde algum valor. Abre a página do filtro, com todos e uma busca.
- **Mais filtros**, em cinco linhas: Prêmios e listas, País e idioma, Pessoas, saga e estúdio, Tags, Votos e classificação. Cada linha diz em veludo o que tem ligado, com o excluído riscado, e abre uma página com os filtros dela.
- **Página com muitos valores** (Tags, País e idioma). Um campo de busca, depois seções com título: a primeira, "Mais usadas", diz quantas são ao todo; as outras são os grupos, cada um com os primeiros chips e "Ver mais (n)" no fim da linha, que traz os próximos ali mesmo e leva o foco ao primeiro deles. No site e no celular um grupo abre com 8 chips; na TV, com 5, para caber numa linha e cada grupo custar um passo do controle. País e Idioma são duas seções: cada uma diz quantos são ao todo, abre com os 12 que têm mais títulos e termina em "Ver todos (n)", que traz todos embaixo, cada um sob a sua letra, com a letra em `text-control-s` `text-fg-2`. Na TV, em vez de todas as letras de uma vez, uma fileira de letras mostra só os da letra escolhida.
- **Nada muda de lugar enquanto está aberto.** Ao abrir, um valor escolhido que não estaria à vista vem primeiro; depois disso, a ordem é fixa. O que foi escolhido numa página e não está na linha é dito ao lado do título.
- **Pé.** O botão com a conta ao vivo ("Ver 9 filmes"; "Nenhum filme com esses filtros"; enquanto conta, o esqueleto e "Contando…"). Com um serviço de streaming ligado, que a conta não alcança, ele diz "até". Acima dele, "Toque uma vez para querer, duas para evitar, três para limpar.", a mesma frase de O que assistir? (#3192), até a primeira exclusão naquele aparelho.

- **Em grupo**, no app, Assistir com vem primeiro e "Só o que ninguém viu" fica no lugar do Já vi.
- **Na TV**, esquerda e direita andam na linha, que rola com o foco e não o deixa sair pelas pontas; cima e baixo trocam de filtro. "Ver todos ›" é a última poltrona da linha, porque ao lado do título o controle não chegaria a ele. Limpar leva o foco à primeira poltrona, já que se desliga.
- **No app, letra grande** (até 200%) aumenta tudo menos o topo, que para em 140% para o título e o Limpar caberem.

As escolhas ficam num rascunho até o botão do pé. Voltar, Esc e o Voltar do navegador sobem um nível, e o foco volta a quem abriu a página. Nenhum menu suspenso. Lançamentos usa o mesmo desenho, só com os filtros dele.

### O que assistir? e Editar o pedido: `new-session.tsx`, `ask-page.tsx`

A tela segue os Filtros (#3191): cada pergunta é um título `title-s` e uma linha de chips em forma de poltrona (`FilterLine`, ou `Option` com `shape="seat"` quando o chip é um campo), que rola de lado no celular e quebra a partir de 900px, onde são duas colunas. "Ver todos ›" abre a página da linha. "Mais ajustes" são linhas de 48px (`PageRow`, as mesmas dos Filtros), com o que guardam em `brand-ink`, numa linha só, cortada.

A página (`AskPage`) ocupa a tela no celular e é uma caixa de 720px no meio a partir de 900px, com Voltar no alto e Recomendar no pé. Ela mora dentro do formulário e só se esconde ao fechar, para o que há nela ir junto: não a troque por um Dialog, que desenha fora dele. O resto do documento fica `inert` enquanto ela está aberta, e o Voltar do aparelho a fecha.

### Faixa de filtros: `filter-sheet.tsx`

Acima da grade: o botão "Filtros · n", que abre o Filtros, e um chip por filtro ligado, que se tira com um toque ("Tirar Drama", "Tirar sem Terror"): o incluído na aparência do escolhido, nunca em veludo cheio, e o excluído na cor dele. No Explorar, todo chip da fileira tem a forma da poltrona (#2830). Tirar um filtro dá o aviso com Desfazer.

### Janela: `modal.tsx`

O que precisa de resposta antes de a página seguir, sobre o mesmo Dialog da folha (#2870): não desliza; Esc, o Voltar do celular e um toque fora fecham, como um cancelar que não responde nada (#2907), e o foco volta para o que a abriu. A falha da votação espera por um dos botões dela. Na `cover`, fora é em volta da coluna. Quatro formas: `confirm`, a pergunta antes do que não tem volta (Excluir Sessão); `question`, a pequena sobre os votos, sempre escura; `reading`, uma coluna para ler sobre a página; e `cover`, a tela inteira (o QR code e o pôster ampliado).

### Popover, menu e combobox: `popover.tsx`, `combobox.tsx`

Tudo o que abre sobre a página sem ser uma folha é do shadcn sobre o Base UI (#2745): um menu de links é o `Menu` (o DropdownMenu, `shadcn/dropdown-menu.tsx`), como os chips do Explorar; um painel de qualquer coisa é o `Popover` (`shadcn/popover.tsx`), como o ⋯ de uma linha, o Ordenar do Explorar, o menu do perfil e o "?" do Cartaz; um campo que abre uma lista enquanto se digita é o `Combobox` (`shadcn/combobox.tsx`), como a busca do Catálogo e "Chamar mais alguém". O ⋯ é um só em toda tela, `MENU_DOTS` de `button-class.ts`: três pontos sem contorno, com alvo de 44px (#2990). Com o mouse, abrem e fecham assim que o botão desce, e não quando ele sobe; o dedo ainda espera o toque terminar, que pode virar rolagem, e um botão que pode abrir uma folha espera o clique (#4841). Fecham num segundo toque no que os abriu, num toque fora e no Esc, que devolve o foco; o Voltar do celular fecha antes de sair da página e não deixa entrada no histórico, nem quando a escolha muda a página por código (`dismiss.ts`). Painel no tom elevado com fio de 1px e sem sombra; linhas de 44px. O Base UI deles vem num pedaço só, no primeiro toque (o gatilho até lá é um botão igual) ou quando o combobox aparece.

No app do celular e da TV, toda pergunta é o AlertDialog de `packages/finder/questions.tsx` (#2871): folha embaixo no celular, painel no meio na TV, a resposta que age em cima e a saída segura por último, em texto. O toque fora cancela.

### Barra de abas: `tab-bar.tsx`

Quatro abas: Hoje, Explorar, Amigos, Você. No celular, presa embaixo, ícone e nome; a atual em brand-ink com o ícone preenchido e `aria-current="page"`. Para quem entrou, o ícone de Você é o rosto de quem assiste, de 24px, até três num grupo, um sobre o outro (`WatcherFaces`), e não há topo (#3685): o que prende no alto da página usa `--page-top`, que é 0 no celular e 64px a partir de 900px. A partir de 900px, uma barra no topo com a marca do Finder (o F e o nome, em SVG na página) à esquerda, as quatro abas lado a lado, a atual com fundo brand-tint, e no fim o rosto de quem está em uso, para quem entrou com a Conta ou com a senha da Casa.

### Rosto e o menu dele: `profile-menu.tsx` (site)

No celular, os rostos ficam na página Você (`ProfileMenuPanel` com `across`, #3685): "Quem está assistindo" em display, com "Editar perfil" em texto à direita; os de cada Casa numa linha só, até as bordas da tela, que rola de lado e abre com quem assiste à vista; e o que vem depois deles numa caixa em raised com fio. O PIN toma o lugar deles na própria página.

A partir de 900px, o rosto de 32px (até três, num grupo) e a seta, num alvo de 44px, no fim da barra. Abre um `Popover` de 288px, com quem está assistindo em title. Dentro, os rostos de 56px, três por linha, com o nome e uma linha caption (Infantil, PIN); o anel velvet marca quem está em uso. O PIN toma o lugar dos rostos, com Desbloquear e Cancelar, as palavras do app, e "Ver todos os perfis" depois de um PIN errado. Depois de um fio, as linhas da página (`MENU_ROW`). O nome da Casa só aparece quando há mais de uma. Com a Conta, os rostos são lidos no toque: até lá, três círculos e três linhas de esqueleto no lugar deles, e, se não vêm, um aviso com "Tentar de novo". No PIN de quem entrou, "Esqueci o PIN" em texto, depois de Desbloquear. Enquanto o servidor confere o PIN, ele fica no campo e o botão mostra que trabalha: no site, a linha que pulsa embaixo das palavras (`BusyLabel`); no app, a forma do texto no lugar dele, como no botão dos Filtros enquanto conta (`busy` do `Choice`). O leitor de tela ouve "Desbloqueando…".

### O que o perfil em uso não abre: `profile-refused.tsx` (site)

No lugar de uma página recusada, a mesma forma da página que não abriu: o porquê no título ("Esta página pede o login próprio"), de quem é o perfil na linha de baixo e um botão que sai dali. Numa página que continua valendo, uma faixa em raised no alto, com fio embaixo, diz o que não foi gravado e some em 8 segundos; se a página já não mostra o perfil aberto, a faixa fica, com "Recarregar a página". Quando é preciso escolher de novo, "Quem vai assistir?" é desenhado no lugar da página, no mesmo endereço.

### Lista de lugares: `link-list.tsx`

O que mora numa aba, uma linha por tela: o nome e a seta. A seta é sempre o ícone, nunca um caractere: `chevronRight` no site e `Chevron` (`packages/finder/mark-glyph.tsx`) no app, no meio da altura da linha; a linha que abre no lugar usa a seta para baixo, e para cima quando aberta (#3196). Você e Ajustes são essas listas, sem legenda nem título de grupo (#2972): o nome basta para dizer o que abre. A legenda fica para a lista em que os nomes não bastam (Pessoas). Linha de 56px ou mais, em raised, separada por fio de 1px; o nome do grupo vai em cima, em overline, na mesma margem do título da tela.

### Quem vai assistir?: `profiles-view.tsx`, `profile-face.tsx` (app), `web-discovery.tsx` (site)

Os rostos são a tela (#3312): o Avatar grande e redondo, sem caixa, o nome embaixo e uma linha caption para o resto (Infantil, PIN, Última vez). No celular, dois por linha até quatro perfis e três a partir de cinco, com a última linha no meio; na TV, uma linha só. O que marca um perfil é o anel no Avatar: velvet no da última vez e em quem está no grupo, que ganha também o ✓ no canto, e branco no foco da TV. Embaixo, uma ação secundária, "Assistir em grupo"; o grupo se escolhe na mesma grade, e no app do celular "Quem escolhe" e o Continuar, o único velvet, ficam num pé preso. O resto é uma lista só (`RowGroup`), com Relatar problema por último. Na TV, atrás de tudo, a imagem larga do primeiro Para você do perfil em foco (#3971), sob 80% do canvas, para a linha caption passar de 4,5:1 até sobre uma imagem branca; o nome do título fica em caption no canto de baixo, à direita, e a troca é um crossfade de 250ms.

### Quem está assistindo: `you-faces.tsx`, `phone-tabs.tsx`, `profile-menu-view.tsx` (app)

O aplicativo do celular não tem topo (#3686). Na aba Você, o rosto de quem assiste fica no lugar do ícone, com 24px; num grupo, até três de 20px, um sobre o outro com fio da cor da barra; enquanto não se sabe de quem é, um círculo sunken. No alto da página Você: "Quem está assistindo" em display, com "Editar perfil" em texto à direita, que desce para a linha de baixo quando a fonte é grande; os rostos de 64px numa linha só, de uma borda da tela à outra, que rola de lado, com o anel velvet e o ✓ em quem assiste; e o que vem depois deles numa lista (`RowGroup`). O PIN abre numa folha embaixo, e Voltar a fecha. Depois de um PIN errado, "Ver todos os perfis" leva a "Quem vai assistir?".

Na TV o rosto é o primeiro item do menu (#3673), na coluna dos ícones: 32px sozinho e 24px num grupo. Aberto, o nome em title-s e "Trocar perfil" em caption ao lado; o foco é o dos outros itens, e ele nunca fica marcado como a página atual. OK abre um painel no meio, com quem está assistindo em title e os rostos de 88px; o PIN toma o lugar deles, e Voltar passa por eles antes de fechar.

### Diário: `diary-grid.tsx`

O que ela viu, em pôsteres por mês (#2983). O título do mês em title-m; embaixo, a grade do Explorar no tamanho que ela escolheu lá (no app, 3 por linha no celular e 5 na TV e no tablet). No canto de baixo do pôster, a Nota no mesmo selo do Explorar, e nada quando ela não deu Nota; no de cima, o cadeado no que só ela vê (no app, "só você"). Sob o pôster, só o dia ("qui 19"), numa linha, e nada quando não há dia. Com a letra do sistema grande, os dois param de crescer onde o pôster acaba (#3180). O nome do filme fica no pôster e no nome acessível. Nenhuma ação na grade: o toque abre a folha da entrada (`diary-entry.tsx`), com Editar em quiet e Apagar em perigo lado a lado e o formulário de cada um embaixo dos dois. O que está longe da tela guarda o lugar sem se desenhar (`content-visibility` no site, blocos de três linhas no app), e é isso que deixa mil entradas rolarem.

### Perfil: `profile-screen.tsx`, `profile-top.tsx` (app)

O mesmo desenho no dela e no de outra Pessoa. Em cima, o Avatar, o nome e desde quando; no de outra, o ⋯ à direita e Seguir embaixo, o único botão velvet. Depois, em seções: os Favoritos, quatro por linha, com "Editar" no título do dela; as contagens, quatro peças iguais com o número em title-m e a palavra em caption, com contorno; as seis últimas do Diário, três por linha no celular e seis onde é largo, com "Ver tudo" no título; as Listas, até 4 cartões, com "Ver tudo" no título do dela e "Ver as 12 Listas" embaixo no de outra; as linhas de menu. Uma seção vazia não aparece; só o convite "Escolher seus Favoritos" ocupa o lugar dela, no próprio Perfil.

O editor dos Favoritos tem em cima os quatro lugares numa linha, os livres com contorno tracejado e o número; embaixo, a busca e uma grade de pôsteres, três por linha no celular, com o título em caption. Pôster e lugar são botões inteiros. O que mudou é dito com Desfazer, e nada aparece em vermelho antes de uma falha.

### Meu gosto: `taste-sections.tsx`, `taste-screen.tsx` (app)

Seções direto na página, com o título e, à direita, a conta. O que só se lê ou se edita no lugar é linha com fio; o que abre outra página fica num bloco de `LinkRow`. Cada linha tem uma ação. Em Notas, e num Veto de filme no app, a linha começa pelo pôster de 48px e a nota vem em estrelas. As palavras das duas telas vêm de `packages/finder/taste-words.ts`.

### Tela: `page-head.tsx`

Uma tela dentro de uma aba (Notas, Diário, Casas, Operações). A página da própria aba não tem volta, no site e no celular. No topo à esquerda fica a volta para a página da aba ou para a tela de cima ("‹ Você", "‹ Meu gosto"), com 44px, e ela continua lá mesmo quando a tela tem barra de ação própria. Embaixo vêm o título em display estreito, uma linha do que a tela guarda e, à direita do título, a ação da tela quando ela tem uma ("Ver a Lista"). A coluna é a de "A largura do computador", com a margem de 16px e o `section` entre as partes; `beside` põe o conteúdo ao lado do título. `ScreenBackLink` (`screen-back-link.tsx`) é a única volta do site (#2828): 44px de altura, a seta de 20px com o traço na margem do texto e 4px até o título. `PageHeader`, `Screen`, `SessionFrame` e `ImportsFrame` já a trazem; a tela que desenha o próprio cabeçalho (Meu gosto) a usa sozinha, e a volta que é um passo da mesma tela passa `onClick` no lugar do endereço.

### Painel: `panel.tsx`

Uma parte da tela, sobre raised, separada da sala por um fio de 1px, com cantos md. O título vai em title-m e, à direita, um aparte curto (uma contagem, uma data); embaixo, uma linha do que o painel guarda. Um título de painel é sempre title-m, também na seção que não pode virar `Panel`. O número com o que ele conta (`StatTile`) usa a mesma caixa: raised, fio de 1px, cantos md.

### Botões: `button.tsx`

O Button do shadcn (`shadcn/button.tsx`, um `<button>` simples), com as variantes da sala: primary (veludo, um por tela), secondary (contorno line-strong), quiet (só texto, brand-ink; `neutral` é o mesmo em fg-2, para o que pede cuidado e não é escolha dela), danger (contorno e texto na cor de erro, nunca cheio, com o ícone da lixeira quando apaga). md tem a altura `control` e lg, `control-lg` (Layout). Botão de ícone sempre 44×44 e com nome (`IconButton`). Um link com cara de botão usa as classes de `button-class.ts` (`buttonClass`, `formButtonClass`).

### Campos e seleção: `field.tsx`

Campo de texto (o Input do shadcn), área de texto (o Textarea) e seleção com rótulo em cima (o Label) (escondido só quando o contexto já diz, como a busca), dica e erro embaixo, cada um na sua linha (nunca ao lado do rótulo, #2990), ligados por `aria-describedby`. A seleção é o NativeSelect do shadcn, o `<select>` nativo com a seta desenhada: o celular abre o seletor do sistema, que todo mundo conhece. Uma escolha entre poucas opções escritas (o motivo de uma Denúncia) é `Choices`: rádios num `fieldset`, uma linha de 44px por opção. O foco do campo é um anel só, de 2px em fg, rente à caixa: o contorno de veludo com o anel afastado era um anel duplo que parecia a ação da tela. A busca de filme (`catalog-combobox.tsx`, a da Indicação) leva a lupa no começo e um exemplo como placeholder ("Ex.: Central do Brasil (1998)"), com o rótulo em cima do mesmo jeito (#1458).

### Segmentado: `segmented.tsx`

Um `radiogroup`, o RadioGroup do shadcn (`shadcn/radio-group.tsx`). Trilho sunken; o escolhido erguido (lifted) e em negrito. Para duas a cinco opções do mesmo eixo (Filmes ou Séries). A Vontade de ver do Cartaz (#2965) é um segmentado de cinco palavras, sem estrela nem número, e pode ficar sem nenhuma escolhida.

### Recomendação em destaque: `finder-hero.tsx`

O começo do Início e da Casa (#2943), igual no app (`packages/finder/home-hero.tsx`): "Para você" em mark-ink (é o que o app acha), o título em **display**, os fatos, Assistir, o veludo da tela, e Minha lista, tudo dentro da imagem. Abaixo de 600px, um pôster 2:3 na margem da página, que nunca passa da barra de abas, com Assistir na largura dele (`control-lg`). A partir de 600px, a imagem de fundo vai de ponta a ponta, as palavras ficam na coluna da página, na metade esquerda, com a sinopse.

- A TV não tem destaque (#3955): o card em foco é largo (`packages/finder/wide-card.tsx`), 16:9 e da altura dos pôsteres ao lado, com o logo do filme no pé da imagem, ou o título em **title-l** sem um que se leia (`film-logo.tsx`, #3959), e, abaixo da imagem, os fatos e até três linhas da sinopse. Ele fica sempre no mesmo lugar, à esquerda, com a fileira no alto da página. No canto de cima, à esquerda, cabe um selo só (#3960): em âmbar, com quem do grupo o título combina; em tom neutro, os episódios novos de uma série (#3961) ou um prêmio. As medidas saem de `openCard` (`viewport.ts`): mude-as só ali. O que se faz com o título parte do card: OK, ou OK segurado.
- No celular, as palavras ficam sobre a cor da sala, sem o pôster por baixo: o título impresso nele aparecia atrás da linha do ano. Na tela larga, o escuro da esquerda afina aos poucos (`packages/finder/hero-shade.ts`, repetido em `finder-hero.css`) e ainda cobre 75% no meio da imagem, onde as palavras acabam: leem a 4,5:1 sobre uma imagem branca e nenhuma borda aparece (#2947). Texto novo entra nesse mesmo bloco.
- O pôster tem o fio de 1px em volta, que o separa da sala quando ele é preto.
- O destaque é a sala escura nos dois temas.
- Falta uma imagem: o pôster e a imagem de fundo se substituem, e sem as duas fica o F do Finder.
- O trailer (`hero-trailer.tsx`, no site e no app) fica sobre a imagem e leva o mesmo escuro por cima, então as palavras leem igual. "Parar trailer" e o botão do som ficam, no site, no canto de baixo, à direita. No Início da TV, ele toca dentro do card em foco, sob o título (`card-trailer.tsx`, #3956), "Parar trailer" é o último botão da folha do card e não há botão do som (#3421); na página do filme e da série, os dois são linhas da lista (#3964). Abaixo de 600px de largura ou 480px de altura não há trailer, e o código dele nem carrega.
- O esqueleto usa a caixa do destaque (`BOX` no site, `heroBox` no app): mude a altura só ali.
- No Início de quem não tem Conta (#2989, `visitor-home.tsx`), a imagem (`HeroArt` com `aside`) vai de ponta a ponta no celular, logo abaixo do topo. A partir de 600px ela fica nos 62% da direita e a borda esquerda se desfaz na cor da sala: as palavras ficam ao lado, e um arquivo de 780px basta. O `sizes` diz menos que a largura real de propósito; aumentá-lo traz o arquivo de 1280px e atrasa a maior pintura da página.
- Com o destaque, "O que assistir?" é secundário. Com uma Sessão hoje, o destaque sai e "Voltar para a Sessão" é o veludo; na primeira visita, o veludo é do guia e Assistir é secundário.

Abaixo dele, no site e no celular, a pergunta e "O que assistir?" ficam numa linha só, também a 360px: se faltar largura, quebra a pergunta, nunca o botão. Na TV, a primeira fileira abre a página e o começo da seguinte fica à vista com a letra em 100% (#3955); "Para começar" fica depois dessa fileira (#3421). A Última Sessão (`last-session.tsx`, no site e no app) fecha a página: um cartão em `raised` com o `RowCover` grande, os nomes com as estrelas e as ações secundárias, embaixo no celular e à direita a partir de 900px e na TV. As Sessões que faltam contar são uma linha de 44px no pé do mesmo cartão (#2944).

### Lista de Sessões: `session-list.tsx`

Um cartão em `raised` por Sessão, inteiro um toque, sem botão dentro (#2981): pôsteres de 56px à esquerda, um quando há filme e três quando ainda não há, e ao lado o título (o filme, ou quem estava), o dia em caption e as estrelas de cada um. Uma coluna no celular, duas a partir de 900px e na TV, três no site a partir de 1360px. O aviso das que faltam contar é uma linha de 44px em `brand-tint` no site e um `ListRow` no app, entre o título e a lista; sem nenhuma, não existe. As três telas desenham a mesma linha (`SessionRow`, `packages/finder/session-list.ts`; no app, `session-rows.tsx`).

### Cartão de Lista: `list-card.tsx`

As capas dos 4 primeiros filmes lado a lado, de borda a borda do cartão, e embaixo o nome (até duas linhas) e a contagem (#2986). O lugar do filme que a Lista ainda não tem fica vazio, no tom do próprio cartão, porque o sunken é de filme sem pôster (#2987). Assim todo cartão tem a mesma altura. O Perfil usa o mesmo cartão. Um por linha no celular, dois a partir de 560px e na TV. No app é o `ListCard` de `personal-lists.tsx`; o que os dois dizem está em `packages/finder/list-card.ts`.

### Seletores de temporada e de faixa: `season-selectors.tsx`

Um botão secundário de 48px com a escolha de agora e a seta. Abaixo de 900px ele abre a folha (`auto`); a partir daí, um `Popover` embaixo dele. As linhas são as mesmas nos dois (`MENU_ROW`), uma por opção, com ✓ na de agora, que recebe o foco. Sem escolha não há botão: uma temporada só não tem o dela, e a faixa sozinha diz “Episódios 1–100”. Numa temporada longa a fileira fica presa embaixo das abas, no tom do que está atrás dela, numa tela com 600px de altura ou mais.

### Cartão de episódio: `episode-card.tsx`

A imagem em 16:9 por cima, com o disco de reproduzir no meio, e ela inteira é o botão (#2976). Embaixo, ou ao lado da imagem na página do desktop (#2975), o nome com o ⋯ ao lado, uma linha com o estado em `brand-ink` e os fatos em fg-2, e duas linhas da sinopse. Sob a sinopse, uma linha só de links em `brand-ink`, de 44px, com Detalhes e o que troca o idioma dela (#4415, #4419): Detalhes abre ali a sinopse inteira e os créditos, e só aparece quando dizem mais que o cartão; Ver original e Ver tradução ficam sempre à mão, e Traduzir espera os detalhes abertos. Nenhuma outra ação tem linha própria: o ⋯ abre a folha do episódio (`episode-menu.tsx`, #2977), com o código e o nome no título, a sinopse inteira e cada ação num botão da largura da folha. Uma ação sozinha fica no lugar do ⋯, em texto. O que o player diz (a falha e a saída dela) ocupa o lugar da imagem, no tamanho dela. A largura para onde o player para (`--player-room`), para a imagem e o vídeo terem o mesmo tamanho numa janela baixa. Sem imagem, "Temporada N" e "Episódio N" em display sobre a arte da série a 25%. No app é o `PhoneEpisode` de `phone-episodes.tsx`; na TV e a partir de 600px, a imagem fica ao lado do texto.

### Card do Finder e menu de opções

O `FinderCard` de `finder-card.tsx` mostra a capa, o progresso, o episódio, o Já vi e a legenda. O `CardMenu` de `card-menu.tsx` envolve o link e põe o ⋯ na legenda, ao lado do título (#2940): os pontos, em fg-2 e sem disco, terminam na borda da capa, e o alvo de 44px começa embaixo dela e tem a altura da legenda. No site, o card dentro dele recebe `menu`, que guarda o lugar dos pontos no título; no app, o próprio `CardMenu` diz isso ao `TitleCard`. Na TV nenhum card tem o ⋯, nem um resultado da busca: o título vai até a borda da capa, o OK segurado no card abre a folha, e cada Para baixo vai à fileira seguinte (#3327, #3423). O ⋯ de uma página, como o do título, o de um episódio e o de Amigos, continua na TV.

O ⋯ e o toque longo no card (na TV, o OK segurado) abrem a mesma folha (#2968): o `Sheet` no site e o `Dialog` no app, embaixo no celular e no meio na TV. Um card tem uma folha só, com o nome do título e nesta ordem: Assistir, quando dá para ver (o único botão cheio), Já vi, as cinco estrelas, Minha lista, Pôr numa nova Lista (que troca as opções pelo formulário de Listas, #2986), Ver detalhes, as ações da fileira e, na TV, Parar trailer ou Ver trailer, quando o trailer que toca no card é o daquele título (#3421). Cada ação é um botão da largura da folha, e as estrelas ficam no meio (`centred`), nos três clientes (#2947). Já vi, a nota e Minha lista respondem na própria folha e no card atrás dela, e o Desfazer aparece ao lado do nome. O toque longo leva 500ms (`long-press.ts` no site) e não abre o título nem o menu do navegador; quem usa o teclado ou o leitor de tela chega a tudo pelo ⋯. Na TV, o leitor de tela ouve "Segure OK para mais opções" em cada card. A mesma frase aparece uma vez por aparelho no pé do primeiro Início com títulos, na pílula de "Volte de novo para sair" (`hint` de `tv-shell.tsx`), sem receber o foco nem mover a página (#3423). Ao fechar, o foco volta ao que abriu. A visitante vê Ver detalhes e os caminhos para Entrar.

### Pôster e card do filme: `poster.tsx`, `finder-card.tsx`

A capa em 2:3, cantos md. Sem imagem, o título escrito na capa, estreito. Sobre a capa ficam só os selos. A legenda são sempre duas linhas, para toda fileira ter uma altura só (#2940): o título, cortado em uma, e o ano com uma nota, a prevista em mark-ink ("★ 4,5 pra você") ou, sem ela, a do IMDb. Num card estreito sai o "pra você" e, no mais estreito, o ano. O leitor de tela ouve o nome inteiro, a duração, as duas notas e a confiança. O Já vi fica no pé da capa, num selo de 28px no tom da página, no corpo de **title-s**: a nota dela com a estrela em veludo ("★ 4,5") ou, sem nota, o ✓ (#2964). O selo âmbar no canto ("Escolha do app") é opcional.

A barra de progresso (`PlaybackBar`, #2032): no pé da capa, 4px, o trilho em line e o assistido em brand, nunca cheio (até 99%); o leitor de tela ouve "assistido 49%". Vem só com a fração que o motor dá, estritamente entre 0 e 1 e nunca de um título que ela tirou de Continuar assistindo; sem fração, nada. Toda capa a mostra igual: a página do filme, as Prateleiras, Explorar, as Listas e as Sessões.

### Controle da TV: `tv-remote-view.tsx`, `tv-remote-player.tsx`, `tv-remote-panel.tsx` (site), `remote-view.tsx`, `remote-player.tsx`, `remote-panel.tsx` (app)

Duas faces e um botão que troca entre elas, sempre no mesmo lugar (#3764). O player tem a imagem em 16:9, os ícones do player e a barra em `mark`. Reproduzir é um disco cheio em fg, porque o veludo do controle é do OK. Cada painel abre de um ícone com o nome embaixo; um botão novo entra nessa linha, que quebra em duas. "Pular abertura" fica sobre a imagem, no canto de baixo à direita (no site largo, ao lado das palavras), para não mover nenhum botão. Em pé, os botões ficam embaixo da imagem; deitado e ao lado das teclas, sobre ela, com a sala escurecendo a imagem.

O painel abre numa folha, com as linhas que a TV manda (#3765): a bandeira e o código, o nome, uma nota e a marca na que está em uso; uma Fonte usa o cartão dela. Uma página abre no lugar da outra, com "Voltar" ao lado do título. Enquanto a TV não responde, ficam as linhas em esqueleto.

### Cabeçalho da tela: `page-header.tsx`

A volta para a página da aba ("‹ Explorar", o `ScreenBackLink`), o título estreito e uma linha do que a tela tem. `PageHead` é o mesmo cabeçalho sem a volta. Um título que recebe o foco ou dá nome a uma seção usa a mesma aparência pelo `PAGE_TITLE` de `page-title.ts` (#2832). Toda tela abaixo de uma aba começa assim, então a que esconde as abas com a própria barra de ação continua com a saída no topo.

### Segmentado de links: `segmented-links.tsx`

O segmentado quando cada opção é um endereço (Filmes · Séries, Data · Nota prevista): diz a atual com `aria-current`. A mesma forma do segmentado, cada opção com 44px. Uma opção pode levar a conta do que guarda depois do nome ("Você disse 2", #2834).

### Prateleira: `shelf-row.tsx`

Uma fileira com título de cards que rola de lado, três e um pedaço no celular, até a borda da tela. É o Carousel do shadcn (`shadcn/carousel.tsx`, sobre o Embla), como as outras fileiras de capas (o elenco, a Grade de sementes, as prateleiras e os serviços da Galeria): o dedo rola como sempre; com o mouse, a fileira se arrasta, as setas ao lado do título andam uma página (apagadas em cada ponta, sumidas quando tudo cabe) e as setas do teclado também. Carregando, o título e os cards em esqueleto. Cada página começa na borda da coluna, alinhada com o título: o primeiro card inteiro, a sobra só à direita. Uma Prateleira do Hoje que guarda mais que a fileira tem "Ver todos" ao lado das setas; perto do fim a fileira traz mais cards sozinha, com um card em esqueleto enquanto vêm, e termina no card "Ver todos", do tamanho de uma capa, com quantos filmes ela tem (#1479); se eles não vierem, no lugar dele fica um card igual com "Tentar novamente" (#3487).

### Continuar assistindo: `continue-row.tsx`

No Início da TV (#3962), o cartão em foco mostra uma cena do Episódio que o OK vai tocar. Se ela terminou um, já vê o seguinte. No lugar dos fatos da série vêm o código, o nome e quanto falta ("T2E4 O forno a lenha · faltam 19min"). O leitor de tela também anuncia o Episódio e o tempo. Sem uma cena confirmada desse Episódio, fica a imagem larga da série ou, na falta dela, o pôster. Nas outras fileiras ficam a imagem e os fatos da série.

O filme mantém a imagem do título e traz o tempo restante antes dos fatos. Tanto no filme quanto no Episódio, o cartão só mostra quanto falta se ela já começou e a duração é conhecida. O tempo é arredondado para cima em minutos.

A fileira do Finder (#1973) no Hoje de quem entrou (#2027): uma Prateleira com o card do título do Finder (a capa, a barra de progresso, a etiqueta do próximo episódio), na regra da fileira do Finder (`homeRows`: um filme entre 3% e 95%, não tirado, ou uma série com episódio por ver). Cada card tem o `CardMenu`, com a ação extra "Remover de Continuar assistindo" (#2030), que tira o card da fileira no lugar e passa o foco ao primeiro card; se falha, o card fica e uma linha diz por quê. O texto vem por props (`labels`).

### Grade de pôsteres: `poster-grid`

Toda grade do Explorar usa a classe `poster-grid` (`ui/base.css`) e o `usePosterGrid` de `ui/poster-grid.ts`; o app usa o `posterGrid` de `viewport.ts`. As colunas de cada tamanho vêm de `packages/finder/poster-size.ts`: mude ali e na classe juntos. O `<html>` traz o tamanho (`data-posters`) antes da primeira pintura, então a página e o esqueleto já nascem na grade certa. Com 4 por linha no celular, a classe esconde a legenda (`data-card-caption`) e só mostra o ⋯ (`data-card-menu`) com o foco do teclado; o toque longo abre a mesma folha. No app, o `CardMenu` recebe `dots={false}`.

### Mais da lista: `virtual-grid.tsx`

O pé de uma grade que cresce ao rolar: o botão que pede a próxima página à mão; enquanto ela vem, os esqueletos dos cards onde ela vai cair; quando falha, o porquê em cima do mesmo botão. Numa lista de linhas (o Diário, o Feed, os seguidores), sem esqueletos de card: `skeletons={0}`.

### Linha de menu: `button-class.ts`

As classes de um menu pequeno (o "…" de uma capa): linhas de 44px no tom elevado, com fio de 1px.

### Bloco do Feed: `feed.tsx`

O que uma Pessoa viu perto (#2960): o nome e a conta em title-s, os dias numa linha caption e cinco lugares em 2:3 numa fileira que não rola, com a nota dela embaixo de cada pôster. Quando não cabem todos, o quinto lugar é "+8", no tom sunken, e abre a página com o resto. Embaixo, o coração e o balão, cada um com 44px e a conta só quando há; o leitor de tela ouve "Curtir, 2 curtidas". O coração dado enche em brand-ink. Um filme sozinho mantém o pôster ao lado do texto. Uma Lista mostra as capas dos primeiros filmes nos mesmos cinco lugares, embaixo do nome dela (#2987). O app usa `feed-block.tsx`. No topo de Amigos ficam o título, o ⋯ e "+ Adicionar", por extenso, nos três clientes (#3200). Num pôster de 50 ou 60px do app sem imagem, o título vai em 11px, com contorno (`lettering="small"`).

### Linha do filme: `film-header.tsx`

Para listas: capa pequena, título, fatos e a primeira razão; à direita, a nota prevista ou uma ação.

### Linha do Cartaz: `billboard.tsx`, `cartaz-list.tsx`

No site, a data, Votar (ou “Retomar votação”) e o ⋯ ficam numa linha só, inteiros a 360px, e a lista começa logo depois dos Presentes (#3132). Até 410px, ao lado da votação, a data desce para title-l.

A lista da Sessão (#2957) é um bloco raised com fio, uma linha por filme e um fio entre elas, não um card por filme. A linha: capa de 56px, número em fg-2 e título em title-s, ano e duração com uma Nota só, e o motivo que mais conta, com os números dele, em duas linhas no máximo (#3826). Pelo menos quatro cabem numa tela de 390px. A linha inteira é o botão, e nenhuma ação se repete nela, fora o Sim e o Não do app. Aberta, mostra os motivos de cada Presente e as ações. No site ela abre no lugar; no app, por cima da página (`FilmRow` nos dois). A partir de 900px, e na TV, a lista tem duas colunas (#2982). O que os limites tiraram é uma linha só depois da lista.

### Cabeçalho do filme: `film-header.tsx`

A primeira tela da página (#2948). A imagem vai de ponta a ponta atrás do topo. No celular ela se apaga (uma máscara) antes de a capa e o título começarem, então um título de qualquer tamanho se lê no tom da sala. A partir de 58rem ela enche a faixa e se apaga à esquerda e no pé, com a capa de 14rem e as palavras por cima. A capa e o título começam na mesma linha. Ao lado da capa: o título estreito, o original embaixo, os fatos e duas notas, a do IMDb, de 0 a 10, que leva à página dele, e a prevista, "★ 4,5" sobre "pra você · 84%", em mark-ink. As datas de estreia no Brasil são uma linha embaixo dos fatos; na TV, duas ao lado das notas (#3812). Depois, embaixo da capa no celular e ao lado dela na página larga: Assistir em `lg`, o veludo da tela; Minha lista e Já vi, dois contornos iguais (`choice`) com ícone e palavra; e as estrelas dela, sempre à vista. `HEAD_COLUMN` dá a largura dos botões. Quando o player abre, ele ocupa a linha inteira embaixo da capa. Na página, um toque na capa a amplia na tela inteira (`poster-view.tsx`, #3495): inteira e no meio, com o Fechar no alto à esquerda; pinça, dois toques, roda e teclas (+, −, setas e 0) a aproximam até quatro vezes, e o Voltar, o Esc e um toque em volta a fecham. Título sem capa não abre nada. No celular, `title-header.tsx` e `title-actions.tsx`; a capa também se amplia (`poster-view.tsx`, #3497), com pinça, dois toques e arrasto, e o Voltar ou o Fechar a fecham.

Na TV não há capa nem abas (#3964). A imagem vai de ponta a ponta, com o escuro à esquerda, e sobre ela, em até 540px, o logo do filme (ou o título em display), o original, os fatos, as duas notas e até três linhas da sinopse (`tv-title-header.tsx`). Embaixo, uma lista de 420px (`tv-title-list.tsx`): Continuar ou Assistir é o veludo da tela, e as outras linhas são só texto, com 44px, o ícone num espaço que todas guardam à esquerda e, à direita, como a linha está ("Na lista", "★ 4") ou a seta do que ela abre. "Sua nota" vira as estrelas no lugar da linha. Quando há posição salva, "Começar do início" vem logo abaixo de Continuar (#3965). Por que, Sobre, Elenco e Parecidos abrem em duas colunas (#3966). À esquerda, os nomes ocupam 208px. À direita, a 28px da lista, fica o conteúdo da linha em foco. Em Episódios (#3967) a esquerda tem uma linha por temporada, com quantos episódios ela tem em fg-2 embaixo do nome; a direita tem os episódios da temporada aberta, sob o progresso, o botão da faixa (só com mais de 100 episódios) e Baixar temporada. Ele abre com o foco no episódio dela. Sem imagem larga, o pôster fica inteiro à direita.

O alto tem a volta e, na outra ponta, o ⋯ (`film-more.tsx`), com as ações raras em linhas (`menu` do `button-class.ts`). **Um menu só existe com três ações ou mais**; com menos, elas são contornos embaixo das estrelas (`inMenu` do `title-page.ts`).

### Escala de nota: `star-scale.tsx`

Cinco estrelas com metades (`StarScale`, #2939), a do ícone `star`, com o número ao lado ("4,5") e as âncoras "não gostei" e "adorei" embaixo. Cada metade é um alvo de 44px de altura, chamado "4,5 de 5 estrelas": um toque a dá, arrastar pela fileira dá aquela em que o dedo sai, e as setas andam de metade em metade. A nota é escolha dela, então as estrelas cheias são o veludo; as vazias, só o contorno em line-strong. Num formulário, as metades são rádios ou botões de envio. No celular e na TV, `packages/finder/star-scale.tsx`: na TV o foco mostra a metade antes de o OK a dar.

Uma nota escrita é a estrela cheia e o número (`Stars`, `ds/stars.tsx`), no tamanho do texto em volta; o leitor de tela ouve "4,5 de 5 estrelas". As palavras e as contas são de `packages/finder/stars.ts`, uma para os três clientes, e recebem a nota de 1 a 10 que se guarda. A nota do IMDb não usa a estrela.

### O escolhido: `button-class.ts`

O que ela escolheu tem uma aparência só: o contorno de veludo em volta do veludo claro, o texto em fg e em negrito, com o ✓ ou o número. O veludo cheio fica para a ação da tela: Contar, a Nova Sessão, o Editar Presentes e o formulário do Diário tinham três a seis veludos cheios ao lado do botão de enviar (#1350). É o chip incluído, a célula da Nota, a opção marcada (os Climas do Painel), o lado do Declarado na página do filme, o botão apertado (Trocar, Já vi, Não), o Voto de cada filme na revisão dos Votos, o filme marcado em Quem já viu?, a tag escolhida no Painel e a aba de link atual (o ano das Estatísticas; `CHOSEN_CURRENT`, #1283). O veludo claro sozinho, sem o contorno, fica para o que está ligado sem ser escolha (a aba atual), e o erguido para o segmento do segmentado (#1215). O que o formulário marca por ela ("sem nota", "sem reação") tem a mesma aparência enquanto está marcado (#1423). O botão que só envia o que ela ainda não pôs (o ZIP do Letterboxd, o filme de "Pôr na lista" da Casa) é secundário até ela pôr, e o Salvar do Diário é o veludo da folha também na edição (#1282).

### Linha de Evidência: `film-header.tsx`

Uma linha de "Por que cada um vai gostar" no exemplo do Cartaz: de quem é, o texto, "pesa contra" escrito quando pesa contra e a Fonte embaixo, menor, nomeada ("Fonte: Wikidata"). Uma Sessão salva antes dos números (#3826) mostra as linhas dela assim. Nenhuma linha tem grau, em pontos ou em palavras, nem os Declarados e Relatos da página de uma Pessoa (#3829).

### Motivos: `title-reasons.tsx`

"Por que você vai gostar" e "Por que você pode não gostar" (#3825): cada Motivo é uma frase inteira em `body-m`, sem pontos nem sinal, com a Fonte embaixo em caption. Três à vista por seção; o resto abre em "Mais N motivos". No app, cada Motivo é uma parada do controle e do leitor de tela (`title-sections.tsx`), e o botão continua no lugar, com o foco, depois de abrir.

Na linha aberta do Cartaz (#3826), a mesma lista vem embaixo do nome de cada Presente (`GroupReasons`, nos dois), até três por pessoa. Os contrários ficam numa parte só deles, "Por que alguém pode não gostar". No site, os a favor não têm título à vista, só para o leitor de tela (#1644).

### Página do filme

Uma peça só (`ui/film-view.tsx`) para `/filme/<id>`, `/serie/<id>` e a folha cheia que a Galeria abre do pôster: a rota a põe na tela pelo `FilmScreen`, a Galeria pelo `GalleryFilmSheet`. Cada parte é um arquivo, que o `film-view.tsx` só põe em ordem: `film-head`, `film-more` (o ⋯), `film-own-part` (com `film-actions` e `film-rating`), `film-tabs`, `film-seasons`, `film-about-tab` (com `film-about`, `film-reasons`, `film-social` e a Ficha técnica de `film-details`), `film-cast` e `film-similar`, os Parecidos na grade de pôsteres, que chegam depois da página. Na ordem do celular: o cabeçalho, com o que ela mais faz (Assistir leva a visitante a Entrar; sem fonte, é o contorno que diz por quê) e, sob as estrelas, o Registrar no diário, na mesma coluna; e as abas, com a parte que uma delas abre. A Ficha deixa a "Prêmios e listas" as tags que nomeiam um prêmio ou uma lista, e a vírgula de uma lista de nomes nunca começa uma linha. Enquanto carrega, o esqueleto nessa forma.

No site e no celular, as abas (#2975, #2978) são Episódios, Sobre, Elenco e Parecidos, palavras em `control-m` sobre um fio, a atual em negrito com 2px de veludo embaixo. A aba já diz Episódios: a parte não repete um título, e o botão da temporada divide a linha com onde ela parou. Ficam presas no topo enquanto ela rola: sob a barra do site no desktop (`--page-top`), no topo da tela no celular e sob o cabeçalho da folha. O fundo é o da superfície onde estão (`canvas` na página, `raised` na folha). Uma parte nova entra em `TITLE_TABS` e `titleTabs` (`packages/finder/title-page.ts`) e em `TAB_IDS` (`film-sections.ts`), e um título com uma parte só não mostra abas. A parte fechada fica montada e escondida. O que rola até um ponto dela para abaixo das abas.

No desktop, Sobre tem duas colunas, 3 para 2: à esquerda, da sinopse aos prêmios e à crítica; à direita, de quem viu até o fim. Sem "Por que", a esquerda vai até as coleções e a direita começa na Ficha. O episódio põe as palavras ao lado da imagem, para caber mais de um na tela, e o Elenco é uma grade. A Ficha mostra três nomes por função e "mais N" abre os outros.

### Seção de prévia: `preview-section.tsx`

A moldura das seções longas da página do título (#4517), no site (`frontend/src/ui/`) e no app (`packages/finder/`): o título em `title-m`, "Ver tudo" na mesma linha e uma fileira de cartões, todos da altura que a seção dá em `card`. A seção pede a lista em `query` (site) ou `read` (app), desenha a fileira com um `PreviewCard` por item e, em `sheet`, a lista inteira. A moldura cuida do resto: pedir uma vez, perto da tela, os esqueletos na altura final, a falha com "Tentar de novo" e a lista vazia, que tira a seção.

- `above` e `below` ficam em volta da fileira e recebem a lista ou, antes dela, nada: os chips, um aviso, o que um cartão abre no lugar. O que ocupa altura ali guarda o próprio lugar.
- `start` abre a fileira num cartão que não é o primeiro, e `rail` diz qual fileira é, para outra abrir no cartão dela.
- Sem `failed` nas palavras, a seção que falhou some da página. A causa vai para o relatório do mesmo jeito.
- A seção ocupa a largura que recebe e não sabe o que há ao lado dela.
- Na TV, a fileira segura a direita no último cartão, subir leva a "Ver tudo" e descer sai para a próxima seção.

### Retrato: `person-portrait.tsx`

O rosto grande de uma pessoa (#4525), no site (`frontend/src/ui/ds/`) e no app (`packages/finder/`): a foto em 4:5, com o canto `md`, sobre o nome e as funções. Quem tem página é um link só, foto e nome. A foto que falha dá lugar às iniciais, na mesma caixa. Quem não tem foto não leva retrato numa lista longa: vai para a lista compacta depois dele, só com o nome e as funções (`PersonWords` no site, `PersonName` no app). O retrato ocupa a largura do lugar que recebe; `packages/finder/portrait.ts` guarda a proporção e escolhe o tamanho da foto.

### Logo de estúdio: `studio-logo.tsx`

Um estúdio é o logo dele (#4524), no site (`frontend/src/ui/ds/`) e no app (`packages/finder/`), ou o nome, em sunken, quando não há logo ou ele não carrega. O logo do TMDB pode ser preto, branco ou de qualquer cor. Por isso ele fica numa placa clara (`logo-plate`), igual nos dois temas, com um fio de `logo-edge` em volta do desenho, que segura os logos claros. O leitor de tela ouve sempre o nome.

### Linha do tempo das estreias: `film-releases.tsx`, `title-releases.tsx` (app)

Uma seção de prévia com um cartão por data (#4522). Em cima do cartão vão o ano, só onde ele começa, e um traço em line-strong com um ponto. A data do Brasil troca o ponto pela palavra "Brasil", em canvas sobre fg: é um fato, então não leva veludo nem a luz do corredor. Um ano ou mais até a data seguinte é um traço pontilhado, com "18 anos depois" ao lado do ano, e nunca um espaço vazio. A data aberta tem a cara do escolhido, e os países dela ficam embaixo da fileira, em sunken.

### Título sobre a bandeira: `film-other-titles.tsx`, `title-other-titles.tsx` (app)

Uma seção de prévia com um cartão por título (#4523), na proporção da bandeira, 3 por 2. A bandeira (`cover`) enche o cartão e as palavras ficam no pé, sobre uma chapa em raised a 85%: título e país em fg leem a 4,5:1 ou mais sobre o branco e sobre o preto, nos dois temas. O título vai em `title-l`, `title-m` ou `title-s`, conforme o comprimento, para caber inteiro. Um título de vários países mostra a primeira bandeira e "Alemanha +2". Sem bandeira, o código do país fica no canto de cima, e "?" quando o IMDb não diz o país.

### Grade de países: `country-grid.tsx`

O "Ver tudo" por país (#4522), no site (`frontend/src/ui/`) e no app (`packages/finder/`): a busca em cima e uma grade de cartões com a bandeira `tile`, o nome e um detalhe de até três linhas. Um país abre embaixo da fileira dele, um por vez, com a cara do escolhido. Quem a usa dá a lista na ordem que quer e desenha o que um país abre. A busca ignora acentos e maiúsculas, e diz quando nenhum país serve (`packages/finder/country-search.ts`).

### Esqueletos: `skeleton.tsx`

O Skeleton do shadcn (`shadcn/skeleton.tsx`). Cada peça tem o seu (`FinderCardSkeleton`, `FilmHeaderSkeleton`, o botão da folha enquanto conta), na forma e no tamanho dela (o canto do card, `shape="md"`), em sunken, pulsando devagar. Nenhum spinner, texto, barra ou estimativa. O esqueleto de uma página inteira vai dentro de `UntilOpen` (`ui/lost-page.tsx`; o `PageSkeleton` já vem), que aos 10 segundos mostra "Esta página não abriu". Uma busca que pergunta ao servidor usa o `useTypedSearch` (`packages/finder/typed-search.ts`, #3370), que diz quando ela está a caminho, falhou ou não achou nada: enquanto não responde, uma peça de `ds/searching.tsx` (`SearchingChips`, `SearchingRows`, `SearchingTags`) fica no lugar da resposta.

### Nota na página: `notice.tsx`

O que a tela diz depois de um envio ou sobre ela mesma ("Você segue Ana.", "Este Perfil está oculto"), no fluxo da página, não preso à janela. Três tons: `info` em sunken, `ok` com o ícone de certo, `alert` na cor de erro e em `role="alert"`; os outros em `role="status"`.

### Aviso: `toast.tsx`

Um por vez, acima da barra de abas, ou da barra de ação da tela, nunca sobre ela, em `role="status"`. Uma frase, uma ação quando há ("Desfazer") e Fechar, os dois de 44px. O `neutral` é a barra invertida; o `ok` (o Refeito do Cartaz) tem a cara do aviso `ok` da página: raised, fio de 1px e o certo. Não fecha sozinho: quem chama decide quando ele sai.

### Estado vazio: `notice.tsx`

Ícone num quadrado sunken, título que diz o que aconteceu, uma frase do que fazer e uma ação ("Limpar filtros"). Nunca só "Nada aqui".

### As telas de Hoje (#991)

A Nova Sessão, o Cartaz, o Link da Sessão e o swipe, Contar como foi e Como foi dividem as peças de `session-frame.tsx`, fora de `ds/`: a moldura (a sala de ponta a ponta, a coluna da página e o `ScreenBackLink`, que a página de uma aba não leva; o fundo da barra de ação vai de ponta a ponta da janela, com o conteúdo na coluna, #2832) e as marcas (as palavras de estado na capa, a capa sem moldura e o pedido numa linha de fatos, com as palavras do Dono num fundo sunken). "novo", "escolha do app" e "Aposta" levam a luz do corredor; "sim" leva o veludo; "trocar", a poltrona ocupada. Os botões dessas telas vêm de `session-actions.ts`, sobre `ds/button-class.ts`.

### Ícones: `icons.tsx`

Desenhados à mão no mesmo traço (1,75px, pontas redondas), 24px por padrão; a aba atual preenche o ícone. Nenhum pacote de ícones.

### Bandeiras dos idiomas: `language-flag.tsx`

O idioma de um áudio ou de uma legenda é uma bandeira pequena com o código ao lado (PT, PT-PT, EN, ES, LAT); sem bandeira própria, só o código. As bandeiras são desenhos nossos, em `packages/finder/language-flags.json`, nunca emoji, que o Windows mostra como duas letras. As cores são as da bandeira e não contam na regra das duas luzes. Um idioma que é só palpite fica apagado, com "?" (#3645).

### Bandeiras dos países: `country-flag.tsx`

Um país é a bandeira dele, 3 por 2, num canto de `xs` com um fio de `line`, que segura as bandeiras brancas no tema claro. São outro conjunto, o `country-flag-icons` (MIT), copiado sem mudança em `frontend/public/flags/`. As cinco desenhadas por nós continuam só para os idiomas, e uma tela não troca uma pela outra: o idioma sempre leva o código ao lado, e o país, o nome.

- A bandeira é enfeite, e o leitor de tela a pula. Quem a mostra escreve o nome do país ao lado ou embaixo.
- Um país que acabou, uma área como "Mundial" e uma bandeira que não carregou mostram o código no mesmo quadro, em fg-2 sobre sunken.
- Três tamanhos: `row` (30 por 20) numa linha de texto, `tile` (60 por 40) numa grade e `cover`, o fundo de um cartão que escreve sobre a parte de baixo dela: sem fio nem canto, que são os do cartão, e com o código no canto de cima.

### Prêmios e crítica: `film-prizes.tsx` e, no app, `title-prizes.tsx`

Uma faixa de peças de 104px que quebra na largura que recebe (#4526): três por linha num celular de 360px. Cada peça tem o desenho em 64px de altura, uma palavra em caption e o nome em `control-s`, tudo centrado.

- **Selo.** Um traço nosso de `packages/finder/seals.json`, na grade dos ícones, dentro de uma moldura de 52px que diz o que ele é: medalha cheia em fg, com fita, para o prêmio ganho; aro em `line-strong` para a indicação; quadrado sunken para a lista. A palavra em cima do nome diz o mesmo. Nunca a marca, a estatueta ou o troféu de alguém; um prêmio sem desenho usa a estrela.
- **Medidor.** O número em `title-l`, uma barra em fg sobre sunken com fio `line-strong` e a escala embaixo. Verde, vermelho e âmbar não entram: a crítica não é escolha dela nem palpite do app.
- O desenho é enfeite para o leitor de tela. No app, a peça é uma parada só do controle e diz tudo ("Indicação: Urso de Ouro").

## Browser surfaces

- Foco: anel de 2px em brand-ink, afastado 2px, em todo controle; o campo de texto, um anel de 2px em fg, rente à caixa (#1458). Na TV, um anel de 3px em fg, um só na tela, desenhado pelo Android sobre o que o OK apertaria (`FocusOutline.kt`, #3327): o JavaScript não pinta outro.
- A folha usa o `::backdrop` do `<dialog>` para a sala escurecida.
- `color-scheme` segue o tema.

## Do's and Don'ts

### Do:

- **Do** usar o chip de três estados para todo filtro que pode incluir ou excluir.
- **Do** dizer a conta antes de aplicar ("Ver 9 filmes").
- **Do** dar a cada carregamento o esqueleto da peça que vai chegar.
- **Do** manter alvos de 44px ou mais.
- **Do** conferir cada peça no claro e no escuro, a 390px e a 1280px, na história.
- **Do** escrever o estado em palavras para o leitor de tela (incluído, excluído, previsto para você).

### Don't:

- **Don't** pintar de vermelho ou âmbar fora dos papéis deles (The Two Lights Rule).
- **Don't** pôr dois botões vermelhos cheios na mesma tela.
- **Don't** usar spinner fora do player. Nele há dois: o que gira sobre a imagem parada enquanto o filme carrega, e a marca de troca, um arco de 12px no canto do botão de Qualidade ou de Voz, enquanto o arquivo que a Pessoa escolheu se apronta e o filme continua (decisão do Dono de 2026-12-26, #3911).
- **Don't** usar sombra, gradiente decorativo ou desfoque de fundo.
- **Don't** desenhar o cinema (rolo, claquete, pipoca, neon, grão).
- **Don't** usar a forma de poltrona fora dos chips de filtro.
- **Don't** mostrar estado só pela cor.
