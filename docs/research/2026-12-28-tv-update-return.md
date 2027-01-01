# Como voltar ao app depois de uma atualização na TV ([#4993](https://github.com/YgorPerez/filmes/issues/4993))

**Recomendamos manter o instalador atual por `ACTION_VIEW`, menos na TV com Android 9 (Fire OS 7), que tem [um caminho próprio](#fire-os-7-o-app-se-reabre-e-usa-o-perfil).** Na TCL, ele ofereceu **Abrir** depois da atualização. Com o perfil de compilação (`.dm`), a TV voltou à tela inicial do sistema. Em nenhuma das duas TVs o app de teste voltou sozinho em cinco segundos, com ou sem perfil.

A TCL confirmou a compilação na instalação com o perfil. Ainda falta demonstrar que o ganho na primeira interação do Finder compensa perder o botão **Abrir**. A [medição anterior das setas no Finder](2026-12-28-tv-baseline-profile.md) explica por que testar a compilação antecipada.

## O que foi medido

Os pedidos devq 66 e 83 usaram o mesmo app de teste nativo, sem acesso à internet. A primeira versão carregava uma única segunda versão e seus perfis de compilação. Cada tentativa começou com uma instalação limpa da primeira versão. O caminho com perfil usou `PackageInstaller`, o caminho sem perfil abriu o mesmo APK por `ACTION_VIEW` e o terceiro ofereceu um perfil inválido para testar a recuperação. A [primeira implementação](https://github.com/YgorPerez/filmes/commit/8018cc4b972511e350f39a14da4cb2c2b3674f8d) recebeu uma correção para a perda de foco. As duas versões dos pedidos 66 e 83 usaram o mesmo [Installer.kt corrigido](https://github.com/YgorPerez/filmes/blob/4c8f2e868e3299ae99f7bc15bcac572b7b131115/packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/Installer.kt).

A primeira versão gerou um valor aleatório, guardou-o nos registros criptografados da Casa e da Conta sintética e salvou um resumo para conferência. A segunda versão apenas leu os registros com `DeviceRecords` e abriu a Conta com `AccountGuard`. Nas seis trocas, recuperou o valor com a chave existente, confirmou a sessão local e desenhou a resposta ao primeiro OK. O teste não cobriu autenticação no servidor, renovação da sessão, JavaScript ou o Início do Finder.

Cada linha representa **uma tentativa**. Todos os tempos estão em milissegundos. Criação e retomada contam desde o pedido manual de abertura. `Displayed` é a duração que o Android registrou para exibir a segunda versão. Desenho mede da entrada em `onCreate` até o primeiro desenho da tela. OK mede do evento de tecla até o desenho da resposta. Os aparelhos usam marcos diferentes para o fim da instalação.

## TCL (devq 66)

A instalação conta do comando de confirmar pela última vez até a troca do caminho do código pelo sistema. O comando de entrada levou de 61 a 64 ms.

| Perfil   | Confirmações | Instalação | Abertura manual                    | Criação / retomada | Displayed | Desenho |  OK |
| -------- | -----------: | ---------: | ---------------------------------- | ------------------ | --------: | ------: | --: |
| Válido   |            1 |        796 | Comando após voltar à tela inicial | 101 / 165          |       270 |     115 |  10 |
| Ausente  |            1 |        734 | Abrir no instalador                | 119 / 198          |       318 |     146 |  19 |
| Inválido |            2 |        700 | Comando                            | 106 / 169          |       273 |     115 |  10 |

Com perfil válido, o ART registrou `speed-profile/install-dm`. A TCL descartou a entrega a `InstallResult` com `OP_ASSOC_START denied` 2.622 ms depois da confirmação. Nos outros casos, o ART registrou `verify/install`. Sem perfil, o comando de abertura trouxe o próprio instalador em 0 ms. A tabela usa o tempo do app depois de selecionar **Abrir**. Com perfil inválido, o status 4 chegou após 945 ms e o instalador comum abriu 22 ms depois.

### Abertura pelo controle da TCL (devq 89)

Em uma instalação limpa da segunda versão, o ícone apareceu na grade de apps da tela inicial e recebeu foco pelas setas. O botão central abriu o app em 406 ms (`Displayed`). O primeiro desenho levou 128 ms desde a criação e a resposta ao primeiro OK levou 13 ms. A tela indicou ausência de chave e sessão, como esperado em uma instalação limpa.

Depois de remover essa versão, o controle abriu a primeira versão em 478 ms e a tela confirmou a sessão sintética. Ao solicitar a atualização com perfil, o Android pediu permissão para instalar apps desconhecidos daquela fonte. O teste voltou à primeira versão sem abrir as configurações ou mudar permissões. Por isso a navegação pelo controle só foi verificada na instalação limpa. O pedido 66 já tinha autorização para instalar a partir do app de teste e mediu a abertura após a troca por comando.

## Fire Stick (devq 83)

A instalação conta do fim da tela de confirmação até a notificação `PACKAGE_ADDED`, incluindo o atraso dessa notificação. As três aberturas foram manuais por comando.

| Perfil   | Confirmações | Instalação | Tela após 5 s           | Criação / retomada | TotalTime | Displayed | Desenho |  OK |
| -------- | -----------: | ---------: | ----------------------- | ------------------ | --------: | --------: | ------: | --: |
| Válido   |            1 |       4577 | Tela inicial do sistema | 218 / 329          |       499 |       591 |     222 |  30 |
| Ausente  |            1 |       4702 | Tela inicial do sistema | 242 / 387          |       517 |       611 |     230 |  17 |
| Inválido |            2 |       3985 | Instalação concluída    | 203 / 298          |       423 |       521 |     159 |  37 |

O ART registrou `speed-profile` com motivo `install` nas três tentativas. Com perfil válido, o sistema registrou `am_broadcast_discard_app` para `InstallResult` após 3.758 ms. A causa específica do descarte ficou desconhecida. Com perfil inválido, o status 4 veio após 302 ms. Desde a primeira confirmação foram 28.403 ms até a troca, incluindo a espera pela segunda confirmação.

## Consentimento e retorno

Nas duas TVs, cancelar devolveu status 3 e manteve a primeira versão sem repetir a pergunta. Ao reabrir a primeira versão a frio, o valor original continuava acessível. Quando outra janela do app de teste tirou o foco da tela, a sessão de instalação terminou com status 3 sem mostrar o pedido de confirmação. Depois de recuperar o foco, um novo toque abriu a confirmação.

O experimento e o app de teste declaram o mesmo receptor privado. É dentro dele que o sucesso da instalação leva ao pedido de abertura. Em nenhuma das TVs se observou entrega do sucesso ou tentativa automática de abrir a tela. O sistema pode tratar o pacote oficial de outra forma. A recuperação por `ACTION_VIEW` depende de receber uma falha. Ela não cobre um sucesso cuja entrega foi descartada. O reinício do JavaScript pressupõe que o app já abriu.

## O que as tentativas anteriores permitem concluir

Os pedidos 26 e 27 usaram outro app de teste, com um marcador simples. Nenhum modo reabriu sozinho. Na TCL (27), `Displayed` foi de 234 ms com perfil e 243 ms sem ele. Os caminhos de abertura manual diferiram entre os modos. No Fire Stick (26), foram 565 e 470 ms, respectivamente. A ordem se inverteu no pedido 83 e o primeiro OK demorou mais com perfil. As amostras não demonstram ganho repetível.

No Redmi (29), o Play Protect exigiu o envio do app para análise. O teste parou sem envio e sem troca de versão. A confirmação, a recuperação da sessão e o retorno no celular continuam sem validação completa.

## Fire OS 7: o app se reabre e usa o perfil

Medido em 30/12/2026 no Fire Stick AFTSS (Fire OS 7.7.1.8), com um app de teste sem internet e o `ProfiledInstall.kt` do Finder. Só o Android 9 aceita o `.dm` e ainda deixa o app substituído abrir uma tela: o 7.1 recusa o `.dm`, e o 10 restringe a abertura em segundo plano.

- **Reabertura (devq 521).** O sucesso da sessão continua descartado, mas a versão nova recebe `MY_PACKAGE_REPLACED` e se abre. Foram duas atualizações, com uma aprovação cada: 3.994 e 3.801 ms até a versão 2 ficar na frente, com os dados salvos. O cancelamento manteve a versão 1, sem segunda pergunta.
- **Compilação (devq 522).** A mesma sessão, duas vezes com o `.dm` e duas sem. O `base.odex` teve 133.028 bytes com ele e 21.156 sem, iguais nas duas vezes, e o `dex2oat` recebeu o `.dm` só nas duas primeiras.
- **O estado do ART não serve de prova neste Stick.** Ele diz `speed-profile` com motivo `install` com e sem perfil. Compare o tamanho do `base.odex`.
- **O `.dm` sai do próprio APK.** O `primary.prof` que o Gradle escreve para o Android 9 a 11 é igual, byte a byte, ao `assets/dexopt/baseline.prof`.
- **Espaço.** Com menos de 524 MB livres, o Fire OS recusou a instalação (status 6). Os dois pedidos baixaram esse limite só durante o teste.

Falta medir a primeira abertura do Finder depois de uma atualização, com e sem o perfil.
