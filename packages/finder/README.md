# Cliente Finder

Na raiz, rode `pnpm install --frozen-lockfile`. Com o JDK 21, o Android SDK 36 e `ANDROID_HOME` configurados, rode `pnpm --filter @filmes/finder apk`. O app é Expo (SDK 58, `react-native-tvos` 0.88, ADR 0019): o `expo prebuild --clean` gera `android/` a partir do `app.config.ts`, de `plugins/` e de `modules/`, e o Gradle compila. `android/` fica fora do git; nunca o edite à mão. O código nativo mora em `modules/finder-device`. O APK de depuração fica em `android/app/build/outputs/apk/debug/`. O Gradle empacota o JavaScript com o Metro do Expo, sem precisar de servidor de desenvolvimento, também na depuração. O site usa seu próprio adaptador web, sem importar a entrada do Android ou dependências nativas.

O site mantém os carregadores de dados, a sessão, os links, a grade virtualizada e o sistema de design. O aparelho usa a API da Casa (ADR 0014). Os tokens de acesso e de consulta ficam no Kotlin.

## Conferir o player de um APK

Na raiz, com `ANDROID_HOME` e Build Tools 36.0.0, rode uma vez por APK independente, inclusive cada variante por ABI. Use a família pretendida (`phone`, `android-tv` ou `fire-tv`) e o player esperado (`exoplayer` ou `libmpv`).

```sh
node scripts/apk-check.ts phone exoplayer packages/finder/android/app/build/outputs/apk/debug/Finder-debug.apk
```

Guarde o JSON junto da medição. Ele identifica o pacote, a versão e o SHA-256, conta os DEX e lista as bibliotecas por ABI. A saída 0 confirma a presença de uma implementação conhecida (`ExoPlayerImpl` nos DEX ou `libmpv.so` em cada ABI). A saída 1 indica dois players, ausência ou divergência do alvo. A saída 2 (`unverified`) exige investigação. Identifique cada biblioteca nova antes de incluí-la na lista de apoio. FFmpeg, libass e o motor de torrent não contam como players.

A família é declarada por quem roda o comando. Confira a instalação e a reprodução no aparelho separadamente. O teste pressupõe nomes preservados e APKs completos. Código renomeado, incorporado estaticamente ou carregado depois exige revisão das dependências do build.

## O app de laboratório (#5892)

`pnpm --filter @filmes/finder run apk:lab` gera em `android/app/build/outputs/apk/release/Finder-release.apk` o app que a bateria dos aparelhos mede. É a compilação de lançamento, otimizada e sem depuração, com outro pacote (`cloud.temestudo.finder.lab`), que fica ao lado do Finder oficial. O que muda está em `lab/lab.gradle`, que o Gradle recebe por `--init-script`, fora do que a versão de runtime conta. O APK sai com o motor de torrent, que pede Go e o NDK. Para compilar sem ele, chame o Gradle à mão com `EXPO_PUBLIC_FINDER_LAB=1`, `--init-script ../lab/lab.gradle` e `-PfinderNoEngine`.

- **Assinatura.** A chave é `lab/lab.keystore`, igual em toda máquina. Ela é pública, com a senha no `lab.gradle`, e só assina este app. O `release.sh` a deixa fora do código-fonte e da compilação oficial, e o `channels.ts` recusa um arquivo de fontes que a traga.
- **Troca de versão.** Todo APK de laboratório tem o código de versão 1. `adb install -r` troca um pelo outro nas duas ordens, sem desinstalar. Para saber qual está instalado, use o SHA-256.
- **Dados.** O app só fala com o servidor local e entra sozinho na Casa do Bruno da fixture, também quando o servidor reinicia. Ele abre em “Quem está assistindo?”. Não recebe atualização de JavaScript.

```sh
pnpm --filter frontend build
cd frontend && node --import ./e2e/finder-lab.ts .output/server/index.mjs
adb -s <aparelho> reverse tcp:5182 tcp:5182 && adb -s <aparelho> reverse tcp:5181 tcp:5181
```

O `apk:lab` termina com a conferência que todo APK de laboratório passa antes da fila: `node scripts/lab-apk-check.ts <apk>`, na raiz, com `ANDROID_HOME`, Build Tools 36.0.0 e Java. Ela recusa outro pacote, outra assinatura, outro código de versão, um APK que se depura ou que recebe atualizações e a falta de `INTERNET` ou `ACCESS_NETWORK_STATE`. A saída 0 aprova, a 1 traz os motivos em `reasons` e a 2 quer dizer que não deu para ler o APK.

### Agendar a suíte diária (#5898)

Escolha **um** host Linux com systemd de usuário ativo à meia-noite de Brasília, o ambiente do `apk:lab`, Node 24, pnpm, Git, gh na conta YgorPerez, curl, tar, sha256sum e devq com suporte a `idle`. Em `~/.config/filmes/device-suite.env`, defina `FILMES_ROOT` com o caminho absoluto do checkout, `PATH` completo e as variáveis do SDK e do Java. O serviço lê o commit de `ANDROID-RELEASE.md` no pacote de fontes do canal estável, confere o SHA-256 publicado e compila esse commit e o topo de `origin/master` em pastas temporárias. Os dois precisam ter `apk:lab`.

Cada guardião precisa do checkout do commit candidato com as dependências e o frontend já compilado, e das portas locais 5181 e 5182 livres. O executor sobe a Casa inventada de novo para cada medição, inclusive quando reaproveita a instalação. O agendamento usa só essa Casa. A medição com fontes reais exige uma conta e fica fora dele.

Para conferir as unidades sem enviar pedidos, rode na raiz do repositório

```sh
systemd-analyze verify scripts/device-suite/filmes-daily.{service,timer}
```

Para ativar, copie os dois arquivos para `~/.config/systemd/user/`, rode `systemctl --user daemon-reload` e `systemctl --user enable --now filmes-daily.timer`. Confira a próxima data com `systemctl --user list-timers filmes-daily.timer`. O timer persistente pode disparar imediatamente ao recuperar uma execução perdida. Para suspender os próximos dias, use `systemctl --user disable --now filmes-daily.timer`.

Confira `~/.local/state/filmes/device-suite/AAAA-MM-DD.json` pela data UTC. O arquivo reserva o dia mesmo depois de uma falha. Enquanto o serviço roda, o registro provisório diz `no_final_report`. Se continuar assim quando o serviço parar, confira `journalctl --user -u filmes-daily.service`. O relatório final indica os dois aparelhos, pedidos anteriores cancelados e a ação na issue. Sem calibração por aparelho, as medidas só informam. Uma regressão confirmada segura apenas o lançamento do APK. O Dono pode liberá-lo removendo o label `device-regression` ou fechando a issue como não planejada.

## Entrar e assistir

No celular ou na TV, digite o identificador e a senha da Casa. Escolha um perfil ou selecione “Assistir em grupo” e pelo menos dois perfis. Em “De quem é a escolha?”, indique de quem usar a Posição de reprodução e o Perfil de reprodução. A TV mantém essa escolha ao receber um filme. Depois da exibição, use “Registrar que assisti” ou “Registrar que assistimos” na página do filme para dar Notas, se quiser. Para revogar o acesso, compare os quatro últimos caracteres da tela de perfis com os do aparelho na página da Casa.

A TV abre no QR: leia-o com um aparelho pessoal e confirme a Casa; ela continua sozinha. “Entrar com senha” usa a senha da Casa, e “Não consigo ler o QR” mostra o código para digitar em `/tv`. Ao abrir um perfil, aparece a primeira Prateleira com títulos. Voltar leva à Prateleira e depois aos perfis.

Só no celular, ela entra com a Conta da própria Pessoa: em Entrar, toque em “Continuar com a minha Conta” e confirme no navegador, que volta ao Finder sozinho (#3198). A mesma confirmação conecta o celular à Casa dela, e o app passa a abrir no perfil dela (#3199); sem Casa, ela entra só com a Conta e pode conectar depois, em Você. Se ele não voltar, “Usar um código” mostra o código para conferir no navegador. O app mostra o Perfil, as Listas (cada uma abre com os filmes, #2110) e o Histórico dela e, em Amigos, Seguindo (o Feed) e Resenhas. As Estatísticas dela (#2113) abrem por um botão. “Sair da sua Conta” encerra só essa entrada; a Casa continua pareada. Se o perfil dela tem PIN e o celular sai da Casa, a Conta pede a confirmação no navegador de novo, mesmo dentro de outra Casa.

No Android TV ou Fire TV, escolha “Assistir nesta TV” no filme. O player nativo pede a fonte ao servidor (#1874). Use um ambiente de teste com mídia autorizada. Para controlar a TV, abra Você › Conectar celular nela, ou Conectar celular em Opções no player, e leia o QR com o celular da mesma Casa, ou digite o código em Você › Controlar TV no app. A TV lembra do celular, e “Controles conectados” o remove (#3035). Enquanto o Finder está aberto numa TV que lembra o celular, a barra acima das abas abre o controle, com as setas, o volume e o texto da TV (#3036), e “Assistir na TV” manda para ela um filme ou episódio (#3037). A verificação nos aparelhos faz parte do #1876.

## Teste local de transmissão (#1876)

Depois da instalação, a partir da raiz do repositório, rode em terminais separados os dois blocos abaixo.

```sh
pnpm --filter frontend build
cd frontend && node --import ./e2e/finder-fixture.ts .output/server/index.mjs
```

```sh
cd packages/finder
pnpm run prebuild
cd android
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew assembleDebug -PfinderEmulator -PfinderFixture
```

Instale o mesmo `packages/finder/android/app/build/outputs/apk/debug/Finder-debug.apk` nos dois aparelhos. A opção de emulador escolhe x86_64 para todas as bibliotecas nativas, só na depuração. Omita-a para ARM. A opção de fixture cria uma instalação separada (`cloud.temestudo.finder.fixture`) e permite HTTP local. Nos dois aparelhos, encaminhe as portas TCP locais 5182 e 5181 para as mesmas portas da máquina. A pré-carga inicia o app em 5182 e o Google falso com um WebM sintético que permite avançar e voltar em 5181. Cada execução usa uma nova cópia da fixture. Pareie de novo ao reiniciar o servidor.

Se 5182 ou 5181 estiverem em uso no PC, `FINDER_FIXTURE_PORT` e `FINDER_FIXTURE_GOOGLE_PORT` escolhem outras portas dele. O aparelho continua nas mesmas: `adb -s <aparelho> reverse tcp:5182 tcp:15182` e `adb -s <aparelho> reverse tcp:5181 tcp:15181`. Com uma porta ocupada, o servidor não inicia e diz qual é.

Para ver num aparelho uma cópia lenta, recusada ou em preparo, uma conexão que cai e a troca de qualidade (#4669), troque `./e2e/finder-fixture.ts` por `./e2e/device-cases.ts`. O começo desse arquivo diz como usar, e `http://localhost:5181/casos` lista os títulos e o login da Casa.

1. Entre como `bruno@example.org` em `http://localhost:5182`. Leia o QR da TV, ou abra “Não consigo ler o QR”, e aprove-a em `/tv` para a Casa do Bruno. No celular, entre com o identificador e a senha da Casa do Bruno, definidos em `/casas`. Selecione Bruno nos dois. Compare Para você com `/prateleiras/para-voce`, abra o mesmo filme e confira Voltar e o foco.
2. No celular, toque em “Assistir neste celular”. Toque no vídeo para ver os controles, pause e mude de posição. No botão da qualidade, em Ver todas as fontes, alterne entre as fontes de 48p e 96p, e em Opções › Velocidade mude a velocidade. Confira o tempo com o vídeo pausado e em reprodução. Se o aparelho permitir, toque em Opções › Janela flutuante, pause, retome e expanda a janela. Voltar leva ao filme com a última posição e resolução do perfil. Mude a posição em outro aparelho e reabra o filme. O celular mantém a resolução em memória e retoma da posição do servidor. Sem janela flutuante, confira o controle de reprodução e de qualidade em tela cheia. Para episódios, use uma fonte autorizada com as coordenadas do episódio e duas resoluções.
3. Na TV, abra Você › Conectar celular. No celular, abra Você › Controlar TV, digite o código de “Não consigo ler o QR” e confira que a TV não pede aprovação. Abra um filme na TV e pause pelo celular. Feche e reabra o Finder na TV: o celular volta sozinho. Em Opções › Controles conectados, remova o celular e confira que ele só volta com outro código.
4. No celular, toque na barra da TV, acima das abas; ela some quando a TV sai do Finder. Só pelo celular, vá do Início a um filme, dê play, troque a legenda e volte ao Início. Segure uma seta, digite no Buscar e num PIN, e mude o volume na tela e nos botões laterais (#3036). Na página de um filme e na de um episódio, toque em “Assistir na TV” com a TV parada, com outro título tocando, com outro perfil escolhido, com um perfil protegido e sem perfil escolhido (#3037).
5. Recarregue a página do filme no navegador autenticado. Clique em “Continuar de …” e confira o tempo. Celular e TV salvam a posição ao pausar, mudar de posição em pausa, sair e trocar de título. Confira Continuar assistindo com o mesmo perfil em outro aparelho. Ao concluir, o filme sai da lista. Um envio antigo não pode sobrescrever o progresso mais recente. O envio após reconexão faz parte do #1865.
6. Para testar com o Chrome como receptor, rode na raiz `E2E_PORT=5190 E2E_SPECS=live.e2e.ts pnpm --filter frontend e2e`. Rode à parte `pnpm --filter @filmes/finder apk` para gerar o APK ARM de depuração e executar os testes do Robolectric.

Num teste de reprodução com o APK de lançamento, rode antes `adb shell settings put global finder_controlled_starts 1` no aparelho: os inícios dele deixam de contar entre os 100 (#4327). No fim, `adb shell settings delete global finder_controlled_starts`. A depuração nunca conta.

Você › Ler QR lê com a câmera dentro do app, com o CameraX e o ZXing, sem o Google Play Services (#3038). O app pede a câmera só nesse toque. Para testar as recusas, `adb shell pm reset-permissions` volta à primeira pergunta; a segunda recusa seguida é a definitiva, e o aviso passa a abrir os ajustes do app. O emulador mostra um QR na câmera de trás pela cena virtual. A fixture lê só os QRs de `http://localhost:5182`. A câmera do celular abre o app só na versão assinada com a chave de lançamento, que o `assetlinks.json` do site confirma.

## Torrent sem debrid (#1937)

Uma Casa sem Real-Debrid assiste por torrent no celular e na TV. O app leva o motor de torrent [rivulet-engine](https://github.com/rivulet-kodi/rivulet-engine) (o antigo stremio-server-go) como biblioteca nativa. Ao resolver a fonte, o app avisa o servidor que toca torrent. O servidor responde com o torrent escolhido, com o índice do arquivo e os trackers que os addons listaram. O app abre o torrent no motor, numa porta livre de `127.0.0.1`, e o player lê `http://127.0.0.1:<porta>/<infoHash>/<arquivo>`. “Trocar fonte” passa para o torrent seguinte. Um torrent sem pares nem metadados também passa para o seguinte. O cache de peças fica na memória, com limite de 64 MiB (32 MiB num aparelho com menos de 2,5 GB de RAM). O motor envia pedaços à rede enquanto o torrent está aberto, como o servidor do Stremio. Ao fechar a reprodução, o app tira o torrent e para o motor. Nada continua semeando e o cache sai da memória.

O Gradle compila o motor a partir do módulo fixado em `modules/finder-device/android/engine/pin.env`, conferindo a soma e aplicando os `.patch` ao lado (`source.sh`). Isso exige Go 1.27.4 ou mais novo no `PATH` e o NDK r27 (`ANDROID_NDK_HOME` ou `$ANDROID_HOME/ndk/27.*`). A primeira compilação leva alguns minutos por ABI. O APK único leva armeabi-v7a e arm64-v8a, cerca de 25 MB a mais por ABI. Com `-PfinderNoEngine`, o APK sai sem o motor e sem Go. Esse app não toca torrent e mostra o aviso de sempre. Em ARM32, o motor ainda não rodou num aparelho de verdade. A verificação no Fire TV faz parte do #1867.

## Downloads no celular (#1862)

Use um arquivo de mídia autorizado que o Android consiga reproduzir. “Padrão” segue a ordem normal das fontes, inclusive as sem resolução. Para escolher uma qualidade específica, informe o valor numérico 720 ou 1080 em `quality` nas entradas correspondentes de `FILMES_PLAYBACK_SOURCES`. O servidor filtra as fontes antes de tentar abri-las. Se faltar a resolução pedida, o download falha. O Finder não transcodifica. Use “Padrão” para o vídeo sem indicação de qualidade da fixture local.

Na tela do filme, escolha a qualidade e toque em “Baixar só por Wi-Fi”. Para usar outra rede, permita dados móveis. Deixe o app aberto até aparecer “Ver downloads”. Toda a transferência usa a rede escolhida. Se houver interrupção, recomece. Só arquivos completos aparecem na biblioteca. Ao substituir um download, a cópia anterior fica disponível até a nova terminar.

Pare o servidor e reinicie o app. Selecione um perfil local, reproduza o filme e troque de perfil para verificar o isolamento. “Abrir catálogo online” verifica o acesso atual. O celular mantém os downloads e as preferências de reprodução quando perde a conexão ou o acesso à Casa. Se o PIN foi criado em outro aparelho e ainda não foi confirmado neste, o primeiro desbloqueio requer conexão. Depois, o celular confere o PIN localmente. Para trocar de conta, confirme “Sair deste aparelho”. Isso apaga todos os downloads.

## Atualização

A antiga variante completa usava `cloud.temestudo.finder`, código de versão 1085. A depuração mantém o sufixo `.debug`. A distribuição usa as mesmas variáveis do projeto de origem (`FINDER_RELEASE_STORE_FILE`, `FINDER_RELEASE_STORE_PASSWORD`, `FINDER_RELEASE_KEY_ALIAS`, `FINDER_RELEASE_KEY_PASSWORD`). Use um caminho absoluto para o arquivo de chaves. Antes de distribuir, compare o certificado com o último APK distribuído usando `apksigner verify --print-certs`. Confira se o código de versão aumentou e teste a atualização sem desinstalar em cada destino. Nunca substitua a chave.

A atualização lê as antigas SharedPreferences cifradas no lugar, sem copiar ou apagar dados. Preserve exatamente a origem de produção no nome da chave do KeyStore. O aparelho só retira da fila entradas do mesmo acesso após sucesso HTTP. Se perder a confirmação, depende da idempotência do servidor (ADR 0014). Uma falha de envio gera nova tentativa ao carregar os perfis. A fixture do Robolectric recria os registros cifrados antigos, as preferências de qualidade e a reinicialização com uma chave AES de teste. A continuidade real do KeyStore, o histórico de assinatura, o foco com o direcional, o toque, Voltar e o Fire OS exigem as verificações nos aparelhos dos tickets #1876 e #1867.

## Origem e distribuição

O código do aplicativo Android é do próprio Finder. O armazenamento cifrado do aparelho (`DeviceRecords.kt`, #2093) foi reescrito e lê o mesmo formato em disco da versão 1085, então uma atualização não desfaz o pareamento. A interface compartilhada fica em TypeScript e React Native Web; React, React Native TV e Hermes declaram licenças MIT. O Gradle Wrapper segue sob Apache-2.0 e fica fora do APK.

O APK empacota o decodificador FFmpeg do Jellyfin, sob GPL-3.0, e por isso o aplicativo combinado é distribuído sob GPLv3. O NOTICE lista os componentes de terceiros e as licenças deles.

Distribua o aplicativo Android combinado sob GPLv3. Preserve os textos das licenças, os avisos de terceiros e a isenção de garantia. Ao lado de cada download, ofereça acesso equivalente, sem custo extra, ao código-fonte correspondente completo daquela compilação, incluindo cliente compartilhado, modificações, dependências que exigem fonte, arquivo de versões fixadas e scripts de compilação e instalação. Inclua informações de instalação quando a seção 6 da GPLv3 exigir. Antes de publicar, confira as licenças e os avisos de terceiros empacotados, o acesso dos destinatários ao código mesmo com repositório privado e os termos de distribuição incompatíveis. Uma compilação de depuração não autoriza a distribuição.

## Canais Android (#1866)

Um lançamento é um pedido à fila dos aparelhos (`devq`), e quem pede toma antes a trava da `IT-LT-87`: "Lançar um APK", em `docs/agents/failure-routine.md`. O `pnpm finder:release publish` compila num sandbox sem rede e sem as chaves, e assina depois.

O [APK estável](https://finder.temestudo.cloud/android/estavel/Finder.apk) e o [APK de teste](https://finder.temestudo.cloud/android/teste/Finder.apk) têm páginas permanentes com o histórico [estável](https://finder.temestudo.cloud/android/estavel/) e [de teste](https://finder.temestudo.cloud/android/teste/). Cada canal começa vazio (404). As páginas listam também as versões anteriores, inclusive as de teste, mas só a versão da própria página tem o link do APK e o do código correspondente. Os canais compartilham pacote, certificado e sequência crescente de códigos de versão. Para voltar ao estável, espere uma versão mais nova.

Rode os comandos na pasta deste pacote com as ferramentas de compilação 36.0.0 do SDK. Aumente os dois campos de versão em `app-version.json`. Compile em ambiente privado com as quatro variáveis de assinatura originais. Mantenha as chaves fora do repositório. Remova as variáveis de assinatura antes de preparar a distribuição. Forneça o APK completo anterior de origem confiável e o arquivo completo de fontes revisado à parte, conforme a seção sobre origem. Nunca empacote um diretório de trabalho. O único `*.pem` aceito no arquivo de fontes é o certificado público `packages/finder/certs/updates.pem`, igual ao deste checkout. As verificações automáticas não comprovam que o arquivo está completo nem detectam todos os segredos.

```sh
pnpm run prebuild && (cd android && ./gradlew assembleRelease)
node distribution/channels.ts test "$ROOT" "$PREVIOUS" android/app/build/outputs/apk/release/Finder-release.apk "$SOURCE_TAR_GZ"
# Só depois da aprovação separada deste código de versão testado
node distribution/channels.ts promote "$ROOT" "$PREVIOUS" "$CODE"
```

Depois do `assembleRelease`, envie o source map do JavaScript deste APK, para que os Relatórios de falha digam as nossas linhas (#2935): `node ../../frontend/scripts/app-map.ts apk` (`docs/agents/operations.md`).

ROOT é uma árvore local de distribuição fora do repositório. Para publicar, copie só a pasta numerada nova para /opt/filmes/android/ no servidor do Finder. Substitua de forma atômica só o link simbólico relativo aprovado (teste ou estavel) pelo destino local correspondente. Mantenha os diretórios legíveis e acessíveis ao Nginx. Não siga links ao copiar. Confira versions.json, Finder.apk e source.tar.gz com os hashes locais. A publicação do site não distribui o APK.

Depois de publicar e conferir, o `pnpm finder:release publish` apaga do servidor as pastas numeradas antigas, cada uma com o APK e o código juntos. Ficam as que `estavel` e `teste` apontam e as 3 de código mais alto até o de `teste`. Se um canal não aponta para um lançamento, ele não apaga nada. Uma falha nessa limpeza é só um aviso. Uma pasta copiada à mão espera a limpeza da próxima publicação. Um APK só sobe para `estavel` enquanto é o de `teste`. Para voltar `estavel` a uma versão já apagada, copie de novo a pasta numerada que ficou no PC dos lançamentos, se ainda houver uma.

Os canais distribuem só APKs. Informe as novidades em português em `FINDER_RELEASE_NOTES` no passo `test`.

As atualizações de JavaScript vêm do site, pelo `expo-updates` (#2757): cada push no `master` que muda o JavaScript do app o publica, depois do deploy, para os APKs da mesma versão de runtime (a impressão digital do código nativo), assinado com a chave cujo certificado o app carrega em `certs/updates.pem`. Sem o certificado, o app não aceita atualização nenhuma. Uma mudança nativa pede um APK novo. O app entra sozinho no JavaScript mais novo (#3328): antes das páginas, na primeira abertura de um APK, e na volta ao app quando nada se perde (`update-restart.ts`). A chave e o certificado vêm do `frontend/scripts/updates-wizard.sh`; a operação está em `docs/agents/operations.md`.

Em **Você › Sobre o Finder** ficam a versão, a verificação e a instalação do APK disponível. **Receber versões de teste** troca o canal. As novidades que a tela mostra vêm de `release-notes.ts`, iguais no site e no app; `FINDER_RELEASE_NOTES` vai só para o `versions.json`.

Rode `bash distribution/test.sh` para testar os dois canais em um diretório temporário. Os pacotes assinados em miniatura testam só a distribuição. Use os testes Android acima para os dados antigos e o aviso de atualização. Antes de distribuir, atualize uma instalação completa sem limpar os dados, confira a Casa pareada e a qualidade e confirme que uma reprodução pendente sobrevive sem conexão e sincroniza uma só vez ao reconectar.
