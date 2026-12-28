# Finder na TV: o que um Baseline Profile recupera ([#4703](https://github.com/YgorPerez/filmes/issues/4703))

**O perfil funciona, mas só depois que o Android compila o app com ele.** Compilado, ele baixou a mediana das setas simples de 355 para 237 ms e zerou o JIT nas setas. Só que instalar o APK não basta: o Android compila mais tarde, com a TV ociosa. E, nessa hora, o uso real da Pessoa já serve de perfil e dá um resultado melhor, 192 ms.

O ganho que sobra para o perfil é o tempo entre cada atualização e essa compilação. Para aproveitá-lo, a atualização precisa instalar também o arquivo `.dm` do perfil. No Fire Stick isso funcionou: o app já saiu compilado da instalação. O Finder ainda não instala assim, e isso fica para um ticket.

Nenhuma seta chegou a 100 ms em nenhum estado.

## O que entrou no build

`packages/finder/plugins/baseline-profile/tv.txt` tem 16.703 métodos e 5.185 classes: o que o ART viu rodar em três aberturas da rota da TV (perfil, Início, setas horizontais e verticais). O APK cresce 31 KB. A pasta `plugins` conta na versão de runtime, então o perfil chega por um APK novo, e não por uma atualização de JavaScript.

Para refazer depois de trocar o React Native ou o Expo, abra o app no seletor de perfis e rode `node packages/finder/tv-latency-run.ts profile <pasta> --serial <serial> --picker <png> --profile <png>`. Uma regra que não acha mais o método é ignorada, sem erro. Uma captura nova, de uma abertura só, repetiu 97% das regras.

## Os estados comparados

Dois APKs do mesmo código, com e sem o perfil. Seis aberturas de cada estado, em ordem alternada, cada uma com o APK instalado de novo.

- **Instalado:** sem o perfil, como sai da instalação. É o controle.
- **Com o perfil:** o APK com o perfil, aberto uma vez e compilado com `cmd package compile -m speed-profile -f`, o mesmo filtro da compilação ociosa. Levou 28 s; a compilação `speed` inteira do #4409 levou 8 min.
- **Com o uso:** sem o perfil no APK. A rota andou uma vez, o ART guardou o que viu e o app foi compilado do mesmo jeito. É o melhor caso do uso real, porque o uso foi a própria rota medida.

O app de produção no mesmo Stick mostra quando a compilação ociosa acontece: atualizado às 12h05 de 27/12, estava compilado por ela na conferência seguinte, e a última passagem dela foi às 14h03.

## Resultado

Tempos em ms, da tecla até o foco apresentado: p50 / p95 / máximo.

| Medida                           |   n |             Instalado |          Com o perfil |             Com o uso |
| -------------------------------- | --: | --------------------: | --------------------: | --------------------: |
| Setas simples, com a primeira    | 108 |     355 / 875 / 1.483 |     237 / 981 / 1.311 |     192 / 702 / 1.130 |
| Setas simples, sem a primeira    | 102 |     331 / 679 / 1.483 |     233 / 640 / 1.311 |       191 / 406 / 522 |
| Primeira seta da abertura        |   6 |       827 / 929 / 929 |   942 / 1.106 / 1.106 |   744 / 1.130 / 1.130 |
| Para baixo e para cima           |  30 |       258 / 617 / 659 |       269 / 520 / 552 |       240 / 440 / 470 |
| Seta simples até a imagem pronta | 108 |   575 / 1.400 / 1.716 |   484 / 1.372 / 1.802 |   401 / 1.061 / 2.128 |
| OK no perfil até o Início pronto |   6 | 2.785 / 2.887 / 2.887 | 2.497 / 2.837 / 2.837 | 2.402 / 2.748 / 2.748 |

| Outras medidas                            | Instalado | Com o perfil | Com o uso |
| ----------------------------------------- | --------: | -----------: | --------: |
| Setas rápidas sem resposta própria        |   8 de 72 |     11 de 72 |   5 de 72 |
| Rajadas que pararam no título certo       |  24 de 24 |     24 de 24 |  24 de 24 |
| Seta segurada parada em até 350 ms        |   5 de 12 |      5 de 12 |   6 de 12 |
| Memória (PSS), mediana                    |    286 MB |       282 MB |    288 MB |
| JIT por seta lenta (um traço)             |     71 ms |            0 |         0 |
| Custo de quadro, média (um traço)         |    6,3 ms |       5,9 ms |    6,0 ms |
| Custo de quadro, 1% mais lento (um traço) |   75,8 ms |      57,8 ms |   56,7 ms |

Mediana das setas simples (sem a primeira) de cada abertura:

- Instalado: 211, 315, 330, 402, 450, 416.
- Com o perfil: 287, 185, 236, 238, 301, 218.
- Com o uso: 199, 184, 191, 215, 202, 188.

**O que não melhorou com o perfil:** a primeira seta (942 contra 827 ms, com só seis amostras e faixas que se cruzam), o pior caso e a seta segurada.

O perfil e o uso deveriam dar quase o mesmo, e a diferença entre eles não foi investigada.

Os números do `speed` de 27/12 não entram na comparação: aquela coleta pode ter tido um espelho de tela ligado.

## Compilar na instalação

O Gradle já gera o `.dm` do perfil junto do APK (34 KB). Instalar os dois com `adb install-multiple` levou 38,0 s, contra 22,4 s do APK sozinho, uma instalação de cada. O traço da primeira abertura não teve JIT nas setas lentas, contra 61 ms por seta no controle feito em seguida. O instalador do Finder abre a tela do Android só com o APK, e precisaria mudar.

## Execuções descartadas: perfil errado

Das 08h08 às 08h56 de 28/12, 13 gravações, 5 aquecimentos e 3 traces rodaram no perfil de outra Pessoa e foram descartados. O Finder tinha aberto em "Esta página não abriu" ([#4972](https://github.com/YgorPerez/filmes/issues/4972)), e as teclas do roteiro caíram fora do passo no seletor. Os vídeos e os traces foram apagados. As sete gravações anteriores também ficaram fora, para não misturar duas coletas: a tabela só usa as seis rodadas refeitas do zero.

Agora o apertador confere a tela antes da primeira tecla e o perfil aberto antes da segunda, e para sem apertar mais nada se algo difere. Isso vale para `record`, `trace`, `profile` e as rotas que começam no seletor. As do player começam dentro dele e têm a conferência própria.

## Condições

Fire Stick AFTSS (Fire OS 7, Android 9), app de teste sem o Motor, 28/12/2026, das 09h02 às 10h14, sem espelho de tela antes nem depois de cada execução. O método e os limites são os do [#4407](2026-12-27-tv-keydown-baseline.md).
