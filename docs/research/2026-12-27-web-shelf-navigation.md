# Finder na web · Navegação nas prateleiras do Início ([#4428](https://github.com/YgorPerez/filmes/issues/4428))

**No computador, a primeira virada de página de uma prateleira caiu de 331 para 98 ms com o mouse e de 303 para 52 ms com o teclado (medianas), e Voltar de um título agora encontra a prateleira onde ela estava.** Pelo teclado, a primeira virada cumpre a meta de 100 ms em 95% dos comandos. Pelo mouse, 17 de 20 cumprem. No celular emulado, os arrastos já cumpriam a meta e nada mudou. Abrir um título continua fora da meta em todos os perfis, e os cartões ainda aparecem sem imagem ao avançar.

## O que foi medido

A mesma máquina, a mesma Conta e os mesmos perfis do [#4426](2026-12-27-web-first-command.md): Ryzen 7 250, Chrome 159.0.8154.112 headless, computador de 1280 × 720 e Pixel 7 **emulado**. O build de produção de `f2155129e` (base) contra o mesmo com a mudança. A prateleira é "Para você", na fixture do motor. Cada título ganha um pôster JPEG próprio, servido por HTTPS na máquina sob o nome do TMDB. O contexto do Chrome é novo a cada abertura, sem cache e sem service worker.

O celular emulado compara versões. Não prova o que um aparelho físico faz. O teclado não se aplica a ele, e o toque não se aplica ao computador.

Cada abertura avança até o fim da prateleira e volta ao começo, dá dois comandos para a frente e um para trás antes de o primeiro chegar, desce e sobe a página, anda de cartão em cartão pelo teclado, abre um título e volta.

- **Início do tempo:** o evento `pointerdown`, `keydown`, `wheel` ou o primeiro `touchmove`. O mouse e o toque de abrir um título ficam 50 ms abaixados, e esses 50 ms estão nos números.
- **Resposta:** o primeiro quadro em que a prateleira ou a página andou 2 px para o lado certo, o cartão pedido tem o foco, ou a página do título pedido mostra o nome dele.
- **Em repouso:** o cartão pedido está inteiro na prateleira, e ela não anda mais.
- **Imagens prontas:** em repouso, e todo cartão à vista tem a própria imagem. Um cartão com a imagem de outro título conta à parte.

As versões se alternaram em ABBA por 10 rodadas de duas aberturas por entrada. Cada rodada esperou a CPU abaixo de 25% de uso, e nenhuma terminou acima disso. Nenhuma amostra saiu da conta.

## Resposta ao comando

Tempos em ms. Nenhum comando ficou sem resposta.

| Perfil e entrada    | Comando             | Base: até 100 / p50 / p95 / pior | Nova: até 100 / p50 / p95 / pior | Meta        |
| ------------------- | ------------------- | -------------------------------- | -------------------------------- | ----------- |
| Computador, mouse   | primeira virada     | 0 de 20 / 331 / 332 / 332        | **17 de 20 / 98 / 214 / 215**    | parcial     |
| Computador, mouse   | avançar, depois     | 40 de 40 / 82 / 83 / 83          | 40 de 40 / 82 / 83 / 99          | cumprida    |
| Computador, mouse   | voltar uma página   | 60 de 60 / 82 / 83 / 83          | 60 de 60 / 82 / 83 / 83          | cumprida    |
| Computador, mouse   | descer              | 40 de 40 / 65 / 81 / 82          | 40 de 40 / 65 / 81 / 82          | cumprida    |
| Computador, mouse   | subir               | 40 de 40 / 66 / 66 / 67          | 40 de 40 / 66 / 66 / 67          | cumprida    |
| Computador, mouse   | abrir um título     | 0 de 20 / 158 / 164 / 201        | 0 de 20 / 158 / 182 / 217        | aberta      |
| Computador, teclado | primeira virada     | 1 de 20 / 303 / 306 / 309        | **20 de 20 / 52 / 56 / 56**      | cumprida    |
| Computador, teclado | avançar, depois     | 40 de 40 / 24 / 33 / 41          | 40 de 40 / 20 / 39 / 40          | cumprida    |
| Computador, teclado | voltar uma página   | 60 de 60 / 22 / 32 / 41          | 60 de 60 / 22 / 36 / 40          | cumprida    |
| Computador, teclado | de cartão em cartão | 100 de 100 / 20 / 30 / 34        | 100 de 100 / 20 / 27 / 33        | cumprida    |
| Computador, teclado | descer              | 40 de 40 / 45 / 46 / 53          | 40 de 40 / 41 / 46 / 53          | cumprida    |
| Computador, teclado | subir               | 40 de 40 / 45 / 46 / 46          | 40 de 40 / 45 / 46 / 47          | cumprida    |
| Computador, teclado | abrir um título     | 1 de 20 / 106 / 111 / 112        | 0 de 20 / 106 / 134 / 140        | aberta      |
| Celular, toque      | primeiro arrasto    | 20 de 20 / 66 / 68 / 69          | 20 de 20 / 67 / 68 / 94          | cumprida \* |
| Celular, toque      | avançar, depois     | 40 de 40 / 66 / 69 / 97          | 40 de 40 / 66 / 67 / 98          | cumprida \* |
| Celular, toque      | voltar uma página   | 60 de 60 / 66 / 97 / 97          | 60 de 60 / 66 / 97 / 97          | cumprida \* |
| Celular, toque      | descer              | 40 de 40 / 68 / 99 / 99          | 40 de 40 / 69 / 99 / 100         | cumprida \* |
| Celular, toque      | subir               | 39 de 40 / 68 / 100 / 100        | 40 de 40 / 69 / 99 / 100         | cumprida \* |
| Celular, toque      | abrir um título     | 0 de 20 / 431 / 514 / 590        | 0 de 20 / 443 / 495 / 565        | aberta      |

\* Só no celular emulado. Num aparelho físico, continua aberta.

Os três comandos do mouse fora da meta levaram 114, 214 e 215 ms. Abrir um título não mudou de forma que se repita: as medianas são as mesmas, e uma abertura da versão nova é mais lenta que uma da base em 46 a 51% dos pares. Pelo teclado, somando a série com as imagens adiantadas, 5 de 40 aberturas da nova passaram de 112 ms, contra 1 de 40 da base. É pouco para afirmar ou descartar uma piora.

## Repouso e imagens

Medianas em ms (p95 entre parênteses). "Sem imagem" conta os comandos em que algum cartão apareceu vazio.

| Perfil e entrada    | Comando          | Repouso: base | Repouso: nova | Imagens: base | Imagens: nova | Sem imagem: base / nova |
| ------------------- | ---------------- | ------------- | ------------- | ------------- | ------------- | ----------------------- |
| Computador, mouse   | primeira virada  | 464 (466)     | **231 (347)** | 564 (565)     | **331 (447)** | 20 / 20 de 20           |
| Computador, mouse   | avançar, depois  | 217 (1.050)   | 233 (1.049)   | 318 (1.050)   | 332 (1.049)   | 28 / 23 de 40           |
| Computador, mouse   | voltar           | 1.049 (1.050) | 1.049 (1.050) | 1.049 (1.050) | 1.049 (1.050) | 0 / 0 de 60             |
| Computador, teclado | primeira virada  | 436 (439)     | **185 (189)** | 536 (539)     | **285 (291)** | 20 / 20 de 20           |
| Computador, teclado | avançar, depois  | 174 (1.000)   | 173 (996)     | 274 (1.000)   | 272 (996)     | 24 / 23 de 40           |
| Computador, teclado | voltar           | 988 (997)     | 988 (1.004)   | 988 (997)     | 988 (1.004)   | 0 / 0 de 60             |
| Celular, toque      | primeiro arrasto | 640 (661)     | 660 (663)     | 640 (661)     | 660 (663)     | 20 / 20 de 20           |
| Celular, toque      | avançar, depois  | 581 (648)     | 581 (646)     | 581 (648)     | 581 (646)     | 40 / 40 de 40           |
| Celular, toque      | voltar           | 646 (648)     | 646 (648)     | 646 (648)     | 646 (648)     | 0 / 0 de 60             |

Os três comandos seguidos pararam no lugar certo nas 40 vezes de cada versão. Nenhum cartão mostrou a imagem de outro título. O repouso no computador leva perto de um segundo por causa da animação do Embla.

**Voltar de um título.** A página aberta era a do título pedido em todas as aberturas. A prateleira voltou ao lugar em 0 de 40 vezes na base e em **40 de 40** na versão nova no computador, 372 ms depois do primeiro quadro dela com o mouse e 375 ms com o teclado (medianas). No celular, as duas versões voltaram ao lugar em 20 de 20 medições. O teste de comportamento, porém, perdeu o lugar na base também no celular.

## Trabalho dos quadros

Oito aberturas por entrada e versão, com o trace do Chrome, só nos quadros entre um comando e o repouso. Como no #4426, o custo de um quadro é todo o tempo da thread principal desde o anterior, o do medidor incluído. **É uma medida parcial:** composição, rasterização e GPU ficam de fora, o Chrome desenha por software e a cadência vem de uma saída virtual de cerca de 60 Hz. Nenhuma das duas metas de cadência fica provada por ela.

| Perfil e entrada    | Versão | Quadros | Média (meta 6,06) | Pior 1% (meta 16,67) |
| ------------------- | ------ | ------: | ----------------: | -------------------: |
| Computador, mouse   | base   |   2.862 |              1,77 |    9,86 (29 quadros) |
| Computador, mouse   | nova   |   2.745 |              1,74 |    8,93 (28 quadros) |
| Computador, teclado | base   |   2.698 |              1,85 |   10,17 (27 quadros) |
| Computador, teclado | nova   |   2.566 |              1,88 |   10,08 (26 quadros) |
| Celular, toque      | base   |   1.862 |              2,04 |   18,16 (19 quadros) |
| Celular, toque      | nova   |   1.878 |              1,90 |   16,92 (19 quadros) |

## Relógio e incerteza

A página é lida logo depois de cada quadro, e a leitura recebe a hora em que o quadro seguinte começou. O número pode exagerar a demora em até um quadro (17 ms), e não diz quando a tela física mudaria. No celular, isso basta para pôr um p95 de 97 a 100 ms dos dois lados da meta. O medidor custou 0,16 ms por quadro no computador e 0,25 no celular, igual nas duas versões. O dedo simulado espera a página a cada movimento, então um quadro perdido também atrasa o dedo. Por isso o relatório tem uma coluna contada desde que ele solta. Os eventos do trace e da página se alinham por um `performance.mark`.

## As causas e o conserto

- **Primeira virada.** O Embla só carrega quando o mouse ou o foco chega à prateleira, e vinha por `lazy` e `Suspense`. O código chegava uns 60 ms depois do comando, mas a prateleira só andava uns 270 ms mais tarde: [o React revela no máximo um `Suspense` a cada 300 ms](https://react.dev/reference/react/Suspense). Agora ele entra por um estado comum (`useEngine` em `frontend/src/ui/shadcn/carousel.tsx`).
- **Voltar.** Um título abre outro documento, e o Início responde `no-store`, que tira a página do cache de voltar do Chrome. A prateleira nascia no começo. `frontend/src/ui/shadcn/row-place.ts` guarda no `sessionStorage` a página ou a rolagem de cada prateleira, por entrada do histórico. Uma visita nova começa do zero.

O custo de manter é esse arquivo, de 510 bytes e carregado à parte, a propriedade `name` do `Carousel` e um pequeno aumento nos dois arquivos que já existiam (411 e 422 bytes sem compressão). O orçamento de JavaScript do Início não mudou, e a página passa nele.

## O que foi testado e ficou de fora

**Pedir as imagens da página seguinte antes.** O Chrome só pede uma imagem `loading="lazy"` escondida pela borda da prateleira quando ela aparece. Trocar para `eager` as da página seguinte, em 10 rodadas próprias contra a base, acabou com os cartões vazios depois do primeiro arrasto no celular (de 40 para 0 em 40). Em troca, a prateleira parou 50 ms mais tarde (630 para 680 ms). Em outra comparação de três versões, sem esse pedido o repouso voltou a 630 ms, e decodificar antes com `decode()` não ajudou. O tempo a mais vem de desenhar as imagens durante o arrasto: voltar uma página, com elas já carregadas, leva 646 ms em qualquer versão. No computador o ganho foi pequeno (de 26 para 20 viradas com cartão vazio em 40, pelo teclado). Como há uma piora que se repete, ficou de fora. Trocar 50 ms de repouso por cartões sempre com imagem é uma decisão de produto.

**Abrir o título sem trocar de documento.** No celular pareceu cair de 485 para 259 ms, mas só porque os arrastos anteriores tinham adiantado o código da página. Sem isso, o primeiro título levou perto de 3,2 s.

**`scrollMargin`.** O Chrome [estende a margem do carregamento `lazy` a áreas que rolam](https://groups.google.com/a/chromium.org/g/blink-dev/c/cn9_443jGgI), e o [`IntersectionObserver` tem a opção](https://developer.mozilla.org/docs/Web/API/IntersectionObserver/scrollMargin). Não resolve aqui, porque o `main` corta o que passa da borda com `overflow-x: clip`.

## O que falta

- **Abrir um título**, em todos os perfis: é a troca de documento.
- **Primeira virada com o mouse:** 3 de 20 passaram de 100 ms. A causa não foi isolada. Os 50 ms do botão abaixado deixam pouca folga.
- **Cartões vazios ao avançar**, pela decisão acima.
- **O pior 1% dos quadros no celular emulado**, acima da meta nas duas versões.
- **Aparelho físico, GPU e cadência exibida.** Nada aqui os mede.

## Como repetir

Em `frontend/`, com a máquina sem outro trabalho pesado:

```sh
export E2E_SPECS=shelf-navigation.e2e.ts E2E_SHELF_OUT=/tmp/shelf-navigation.jsonl
E2E_SHELF_LAUNCHES=2 E2E_SHELF_BUILD=nova pnpm exec playwright test --workers=1 -g "the time of"
node scripts/shelf-report.ts /tmp/shelf-navigation.jsonl
```

- `E2E_SHELF_TRACE=1` grava o trace, para o trabalho dos quadros. Os tempos vêm só das aberturas sem ele.
- Para comparar versões, guarde o `.output` de cada uma, troque a pasta entre as rodadas em ABBA e use `E2E_BUILT=1` com o nome dela em `E2E_SHELF_BUILD`.
- O arquivo só tem dados da fixture. Não o commite.
