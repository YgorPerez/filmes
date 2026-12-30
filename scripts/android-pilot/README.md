# Ensaio Android do #5574

Rode `bash scripts/android-pilot/compare.sh` com o SDK em `ANDROID_HOME` e o executável do Gradle em `GRADLE` ou no PATH. Use os dois APKs da mesma execução. O script compara os bytes de cada MKV empacotado com a entrada e grava as dependências em `build/exo.txt` e `build/mpv.txt`. Entregue os APKs, os hashes e os relatórios ao #5591. O libmpv 1.1.0 declara GPL-3.0-or-later e exige API 26. A distribuição depende de revisão. O APK Exo usa Media3 1.8.0 e aceita API 24.

Este ensaio mede o custo do player com um arquivo local a 720p. Ficam fora dele a rede, a escolha de fonte, a adaptação de qualidade, o login e os controles do Finder. Os APKs só abrem as três entradas empacotadas. O áudio original conhecido é uma frase do espeak-ng em inglês. A faixa marcada em português é silêncio. A legenda em português do Brasil foi escrita para a frase. O idioma lido só identifica a faixa nessa entrada controlada.

## Aparelhos

Leia `devq help request`. Use somente a fila, com `emulation: false`, Redmi e Fire Stick fixo. Inverta a ordem entre aparelhos. Um pedido por APK. Use o mesmo aparelho para as duas rodadas, sem sobrepor players. Na falta de resultado, mantenha o ExoPlayer do Finder. A reversão é por instalação separada.

1. Anote modelo, API, ABI e temperatura ou estado térmico. Instale e inicie a frio com `am start -W -n cloud.temestudo.finder.pilot.exo/cloud.temestudo.pilot.Pilot` (troque `.exo` por `.mpv` no outro APK). Registre o tempo de abertura, movimento, legenda e fala observados separadamente. Colete as linhas FinderPilot e a temperatura depois de 600 segundos desde o primeiro avanço. Registre falhas, inclusive se a janela ficar incompleta.
2. Feche o piloto e inicie com `--es fixture uncaptained`. Confira movimento sem legenda. Toque ou pressione OK para pausar e retomar. Um toque longo ou seta direita avança 10 segundos. Saia com Home, volte pelos recentes e confira posição e foco.
3. Feche e inicie com `--es fixture rejected`. Confira a recusa silenciosa e tente de novo. O botão deve ficar em foco e a recusa se repetir.

O relógio é amostrado a cada 200 ms. `firstAdvanceMs` começa em onCreate e `stalledMs` soma intervalos completos sem avanço após o início. Use a janela contínua, sem comandos. PSS é do processo. As perdas vêm de droppedBufferCount no Exo e frame-drop-count no mpv. Formato negociado, buffers renderizados, texto visível e fala confirmada são evidências distintas. Uma rodada não estima a taxa de sucesso do #4323.

## Conferência do pacote

Com Build Tools 36.0.0 e `unzip` no PATH, rode na raiz `node scripts/apk-check.ts phone exoplayer scripts/android-pilot/build/outputs/apk/exo/debug/pilot-exo-debug.apk`. Para o outro APK use `libmpv` e `mpv/debug/pilot-mpv-debug.apk` na mesma árvore. Repita com `android-tv` e `fire-tv`. Um resultado positivo identifica o motor empacotado. A compatibilidade com a API do aparelho e a reprodução exigem conferências separadas.

Ao atualizar a ponte JNI, extraia cada `jni/<abi>/libplayer.so` do AAR e confira a entrada DT_NEEDED de `libmpv.so` com `readelf -d` antes de registrar o SHA-256. O verificador exige esses mesmos bytes, a classe MPVLib e libmpv na mesma ABI.
