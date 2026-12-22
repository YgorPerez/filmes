# Cliente Finder

Na raiz, rode `pnpm install --frozen-lockfile`. Com o JDK 21, o Android SDK 36 e `ANDROID_HOME` configurados, rode `pnpm --filter @filmes/finder apk`. O app é Expo (SDK 58, `react-native-tvos` 0.88, ADR 0019): o `expo prebuild --clean` gera `android/` a partir do `app.config.ts`, de `plugins/` e de `modules/`, e o Gradle compila. `android/` fica fora do git; nunca o edite à mão. O código nativo mora em `modules/finder-device`. O APK de depuração fica em `android/app/build/outputs/apk/debug/`. O Gradle empacota o JavaScript com o Metro do Expo, sem precisar de servidor de desenvolvimento, também na depuração. O site usa seu próprio adaptador web, sem importar a entrada do Android ou dependências nativas.

O site mantém os carregadores de dados, a sessão, os links, a grade virtualizada e o sistema de design. O aparelho usa a API da Casa (ADR 0014). Os tokens de acesso e de consulta ficam no Kotlin.

## Entrar e assistir

No celular ou na TV, digite o identificador e a senha da Casa. Escolha um perfil ou selecione “Assistir em grupo” e pelo menos dois perfis. Em “De quem é a escolha?”, indique de quem usar a Posição de reprodução e o Perfil de reprodução. A TV mantém essa escolha ao receber um filme. Depois da exibição, use “Registrar que assisti” ou “Registrar que assistimos” na página do filme para dar Notas, se quiser. Para revogar o acesso, compare os quatro últimos caracteres da tela de perfis com os do aparelho na página da Casa.

Para parear pelo Google no celular, toque em “Entrar pelo navegador” e em “Entrar com Google”. Entre pelo navegador do sistema, confira o código e confirme a Casa. Volte ao Finder para concluir. Na TV, escolha “Entrar com QR”, leia o código com um aparelho pessoal, confirme a Casa e aperte “Já confirmei” no controle remoto. Ao abrir um perfil, aparece a primeira Prateleira com títulos. Voltar leva à Prateleira e depois aos perfis.

Só no celular, “Sua Conta” entra com a Conta da própria Pessoa (#2102): toque em “Entrar com Google”, confira no navegador o código que o app mostra e volte ao Finder. O app mostra o Perfil, as Listas (cada uma abre com os filmes, #2110) e o Histórico dela e, em Amigos, Seguindo (o Feed) e Resenhas. As Estatísticas dela (#2113) abrem por um botão. “Sair da sua Conta” encerra só essa entrada; a Casa continua pareada.

No Android TV ou Fire TV, marque a opção de receptor ao parear e escolha “Assistir nesta TV” no filme. O player nativo pede a fonte ao servidor (#1874). Use um ambiente de teste com mídia autorizada. No celular pareado, escolha “Controlar uma TV” acima da Prateleira ou abra a Casa no navegador. Em Opções › Controles conectados, na TV, o painel lateral mostra o código de quatro caracteres e desconecta um remetente. O celular autorizado pode substituir o título sem perder as aprovações. Para escolher outro filme pela TV, use Voltar e navegue pelo catálogo. Para receber comandos com um acesso anterior ao #1875, pareie de novo. A verificação nos aparelhos faz parte do #1876.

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
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew assembleDebug -PfinderEmulator -PreactNativeArchitectures=x86_64 -PfinderFixture
```

Instale o mesmo `packages/finder/android/app/build/outputs/apk/debug/Finder-debug.apk` nos dois aparelhos. As opções de emulador escolhem x86_64 só na depuração. Omita-as para ARM. A opção de fixture cria uma instalação separada (`cloud.temestudo.finder.fixture`) e permite HTTP local. Nos dois aparelhos, encaminhe as portas TCP locais 5182 e 5181 para as mesmas portas da máquina. A pré-carga inicia o app em 5182 e o Google falso com um WebM sintético que permite avançar e voltar em 5181. Cada execução usa uma nova cópia da fixture. Pareie de novo ao reiniciar o servidor.

1. Entre como `bruno@example.org` em `http://localhost:5182`. Escolha “Entrar com QR” e aprove a TV em `/tv` para a Casa do Bruno com a opção de receptor marcada. No celular, use “Entrar com Google” com a mesma conta e escolha a Casa do Bruno. Selecione Bruno nos dois. Compare Para você com `/prateleiras/para-voce`, abra o mesmo filme e confira Voltar e o foco.
2. No celular, toque em “Assistir neste celular”. Toque no vídeo para ver os controles, pause e mude de posição. Em Opções › Fonte, alterne entre as fontes de 48p e 96p, e em Opções › Velocidade mude a velocidade. Confira o tempo com o vídeo pausado e em reprodução. Se o aparelho permitir, toque em Opções › Janela flutuante, pause, retome e expanda a janela. Voltar leva ao filme com a última posição e resolução do perfil. Mude a posição em outro aparelho e reabra o filme. O celular mantém a resolução em memória e retoma da posição do servidor. Sem janela flutuante, confira o controle de reprodução e de qualidade em tela cheia. Para episódios, use uma fonte autorizada com as coordenadas do episódio e duas resoluções.
3. Na Prateleira da TV, escolha “Receber do celular”. No celular, abra o filme, escolha “Controlar uma TV”, confira o código, aprove na TV e toque em “Assistir na TV”. A TV pede o vídeo para quem assiste nela. Desconecte o celular e confira se o vídeo continua. Reconecte e pause.
4. Recarregue a página do filme no navegador autenticado. Clique em “Continuar de …” e confira o tempo. Celular e TV salvam a posição ao pausar, mudar de posição em pausa, sair e trocar de título. Confira Continuar assistindo com o mesmo perfil em outro aparelho. Ao concluir, o filme sai da lista. Um envio antigo não pode sobrescrever o progresso mais recente. O envio após reconexão faz parte do #1865.
5. Para testar com o Chrome como receptor, rode na raiz `E2E_PORT=5190 E2E_SPECS=live.e2e.ts pnpm --filter frontend e2e`. Rode à parte `pnpm --filter @filmes/finder apk` para gerar o APK ARM de depuração e executar os testes do Robolectric.

## Torrent sem debrid (#1937)

Uma Casa sem Real-Debrid assiste por torrent no celular e na TV. O app leva o motor de torrent [rivulet-engine](https://github.com/rivulet-kodi/rivulet-engine) (o antigo stremio-server-go) como biblioteca nativa. Ao resolver a fonte, o app avisa o servidor que toca torrent. O servidor responde com o torrent escolhido, com o índice do arquivo e os trackers que os addons listaram. O app abre o torrent no motor, numa porta livre de `127.0.0.1`, e o player lê `http://127.0.0.1:<porta>/<infoHash>/<arquivo>`. “Trocar fonte” passa para o torrent seguinte. Um torrent sem pares nem metadados também passa para o seguinte. O cache de peças fica na memória, com limite de 64 MiB (32 MiB num aparelho com menos de 2,5 GB de RAM). O motor envia pedaços à rede enquanto o torrent está aberto, como o servidor do Stremio. Ao fechar a reprodução, o app tira o torrent e para o motor. Nada continua semeando e o cache sai da memória.

O Gradle compila o motor a partir do módulo fixado em `modules/finder-device/android/engine/build.sh`, conferindo a soma do módulo. Isso exige Go 1.27.4 ou mais novo no `PATH` e o NDK r27 (`ANDROID_NDK_HOME` ou `$ANDROID_HOME/ndk/27.*`). A primeira compilação leva alguns minutos por ABI. O APK único leva armeabi-v7a e arm64-v8a, cerca de 25 MB a mais por ABI. Com `-PfinderNoEngine`, o APK sai sem o motor e sem Go. Esse app não toca torrent e mostra o aviso de sempre. Em ARM32, o motor ainda não rodou num aparelho de verdade. A verificação no Fire TV faz parte do #1867.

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

O [APK estável](https://finder.temestudo.cloud/android/estavel/Finder.apk) e o [APK de teste](https://finder.temestudo.cloud/android/teste/Finder.apk) têm páginas permanentes com o histórico [estável](https://finder.temestudo.cloud/android/estavel/) e [de teste](https://finder.temestudo.cloud/android/teste/). Cada canal começa vazio (404). As páginas incluem versões anteriores de teste e ligam cada APK ao código correspondente. Os canais compartilham pacote, certificado e sequência crescente de códigos de versão. Para voltar ao estável, espere uma versão mais nova.

Rode os comandos na pasta deste pacote com as ferramentas de compilação 36.0.0 do SDK. Aumente os dois campos de versão em `app-version.json`. Compile em ambiente privado com as quatro variáveis de assinatura originais. Mantenha as chaves fora do repositório. Remova as variáveis de assinatura antes de preparar a distribuição. Forneça o APK completo anterior de origem confiável e o arquivo completo de fontes revisado à parte, conforme a seção sobre origem. Nunca empacote um diretório de trabalho. As verificações automáticas não comprovam que o arquivo está completo nem detectam todos os segredos.

```sh
pnpm run prebuild && (cd android && ./gradlew assembleRelease)
node distribution/channels.ts test "$ROOT" "$PREVIOUS" android/app/build/outputs/apk/release/Finder-release.apk "$SOURCE_TAR_GZ"
# Só depois da aprovação separada deste código de versão testado
node distribution/channels.ts promote "$ROOT" "$PREVIOUS" "$CODE"
```

ROOT é uma árvore local de distribuição fora do repositório. Para publicar, copie só a pasta numerada nova para /opt/filmes/android/ no servidor do Finder. Substitua de forma atômica só o link simbólico relativo aprovado (teste ou estavel) pelo destino local correspondente. Mantenha os diretórios legíveis e acessíveis ao Nginx. Não siga links ao copiar. Confira versions.json, Finder.apk e source.tar.gz com os hashes locais. A publicação do site não distribui o APK.

Para habilitar atualizações de JavaScript no celular e na TV, defina `FINDER_OTA_PUBLIC` na compilação com a chave pública RSA (SPKI DER em base64, sem quebras de linha, pelo menos 2048 bits). O primeiro APK com essa chave precisa ser instalado. Na distribuição local, `FINDER_OTA_KEY` aponta para o arquivo PEM privado correspondente, fora da árvore publicada, tanto em `test` quanto em `promote`. Informe as novidades em português em `FINDER_RELEASE_NOTES` no passo `test`. Sem a chave privada, o passo de teste gera uma versão só para APK.

O canal extrai o JavaScript do APK verificado. A assinatura cobre canal, código crescente, identificação do ambiente nativo e SHA-256 do arquivo. Uma mudança nos fontes Android, recursos, dependências ou chave exige APK. Para promover, copie também o novo `versions.json` da pasta numerada por substituição atômica antes de mover o link estável. Confira o `index.android.bundle` publicado com o hash do manifesto. Nunca sirva a pasta de trabalho das chaves.

Em **Este aparelho › Versões e atualizações**, escolha o canal para consultar o histórico e verificar a versão disponível. O Finder baixa JavaScript compatível em qualquer rede. A primeira abertura segura experimenta a versão e a primeira tela confirma o início. Se o processo encerrar antes, a próxima inicialização recupera a versão anterior.

Rode `bash distribution/test.sh` para testar os dois canais em um diretório temporário com chaves descartáveis. Os pacotes assinados em miniatura testam só a distribuição. Use os testes Android acima para os dados antigos e o aviso de atualização. Antes de distribuir, atualize uma instalação completa sem limpar os dados, confira a Casa pareada e a qualidade e confirme que uma reprodução pendente sobrevive sem conexão e sincroniza uma só vez ao reconectar.
