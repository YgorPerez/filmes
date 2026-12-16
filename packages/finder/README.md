# Finder client

Run `pnpm install --frozen-lockfile` from the root. With JDK 21, Android SDK 36 and `ANDROID_HOME` set, run `pnpm --filter @filmes/finder apk`. The single debug APK is in `android/build/outputs/apk/debug/`. Gradle bundles the JS with Metro. No development server is needed. The TV renderer requires React 19.1.0. Metro resolves that copy only on Android. The site uses its own React and the web adapter, without importing the Android entry or native dependencies.

The site keeps its loaders, session, links, virtualized grid and design system. The device uses the Casa API (ADR 0014). Grant and poll tokens stay in Kotlin. On either layout, enter the Casa identifier and password, then choose a profile or “Assistir em grupo” and at least two profiles. Under “De quem é a escolha?” select the viewer whose position and preferences the player should use. The TV keeps this selection when receiving a film. After watching, use “Registrar que assisti” or “Registrar que assistimos” on the film to save optional ratings. Match the last four characters on the profile screen with the device on the Casa page to revoke it. For Google pairing on a phone, tap “Entrar pelo navegador”, then “Entrar com Google”, sign in through the system browser, check the code and confirm the Casa. Switch back to Finder to collect the grant. On TV, select “Entrar com QR”, scan the QR with a personal device, confirm the Casa and press “Já confirmei” with the remote. Open a profile for its first populated shelf. Back returns to the shelf, then the profiles. On Android TV or Fire TV, confirm the receiver checkbox during pairing, then choose “Assistir nesta TV” on the film. The native player resolves through #1874. Use a fixture deployment configured with authorized media. On a paired phone choose “Controlar uma TV” above the shelf, or open the Casa in a browser. Match the four characters on the TV before approving. “Controles” disconnects a sender, “Trocar filme” keeps approvals, and Back or “Sair” ends the viewing. A grant from before #1875 needs a new pairing to receive commands. The in-place device check belongs to #1876.

## Local casting fixture (#1876)

From the repository root after install, run these commands in separate terminals.

```sh
pnpm --filter frontend build
cd frontend && node --import ./e2e/finder-fixture.ts .output/server/index.mjs
```

```sh
cd packages/finder/android
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew assembleDebug -PfinderEmulator -PfinderFixture
```

The APK is `packages/finder/android/build/outputs/apk/debug/Finder-debug.apk`. Both devices use the same APK. The emulator flag selects x86_64 for debug only. Omit it for ARM. The fixture flag selects a separate debug installation (`cloud.temestudo.finder.fixture`) and enables local HTTP. Forward device loopback TCP 5182 and 5181 to the same host ports on both devices. The preload starts the app on 5182 and fake Google with a synthetic, seekable WebM on 5181. Each run gets a new fixture copy, so pair again after restarting the server.

1. Sign in as `bruno@example.org` on `http://localhost:5182`. Choose “Entrar com QR” and approve the TV at `/tv` for Casa do Bruno with receiver checked. On the phone, use “Entrar com Google” with the same fixture account and choose Casa do Bruno. Choose Bruno on both devices. Compare Para você with `/prateleiras/para-voce`, open the same film and check Back and focus.
   On the phone, tap “Assistir neste celular”. Tap the video for the Android playback controls, pause and seek. Tap “Qualidade” and switch between the two synthetic renditions (48p and 96p). Check the timestamp while paused and again during playback. On a phone with picture-in-picture enabled, tap “Janela flutuante”, pause and resume from the system window and expand it. Back returns to the film with its last position and resolution for this profile. Reopen after seeking on another device. The phone keeps the resolution in memory and resumes from the server position. On a phone without PiP support, check the full-screen transport and quality controls.
2. On the TV shelf choose “Receber do celular”. On the phone open the film, choose “Controlar uma TV”, match the code, approve on the TV and tap “Assistir na TV”. The TV resolves the clip for its own viewer. Disconnect the phone during playback and check that the TV keeps playing. Reconnect, approve and pause.
3. Reload the film page in the signed-in browser. Click “Continuar de …” and check the timestamp. A phone or TV saves on pause, paused seek, exit and local title change. Check Continuar assistindo for the same profile on another device. Completion removes the film. A stale report cannot overwrite newer progress. Offline delivery belongs to #1865.
4. Automated proof with a Chrome media receiver runs from the root with `E2E_PORT=5190 E2E_SPECS=live.e2e.ts pnpm --filter frontend e2e`. Run `pnpm --filter @filmes/finder apk` separately for the default ARM debug APK and Robolectric tests.

## Phone downloads (#1862)

Use an authorized direct media file that Android can play. “Padrão” uses the usual resolver order, including sources without a resolution. For exact choices, give the corresponding entries in `FILMES_PLAYBACK_SOURCES` a numeric `quality` of 720 or 1080. The resolver filters those requests before trying sources. An unavailable resolution fails without substituting another file. Finder does no transcoding. The local casting fixture has a single unlabelled clip, so use “Padrão” there.

From a phone film screen choose a quality and tap “Baixar só por Wi-Fi”. Allow mobile data explicitly to use another network. Keep the app running until “Ver downloads” appears. The transfer uses the selected network throughout. An interruption requires starting over. Only complete files are published. A replacement leaves the old copy available until the new one finishes.

Stop the fixture server and restart the app. Pick a local profile and play the film, then switch profiles to check isolation. “Abrir catálogo online” requests the current grant. Losing connectivity or revoking the grant leaves local playback intact. To replace the account, confirm “Sair deste aparelho” to remove all its downloads. Local profiles share the phone's access controls.

## Upgrade

The old full flavor used `cloud.temestudo.finder`, version code 1085. Debug keeps the old `.debug` suffix. Release uses the same four environment variables as the fork (`FINDER_RELEASE_STORE_FILE`, `FINDER_RELEASE_STORE_PASSWORD`, `FINDER_RELEASE_KEY_ALIAS`, `FINDER_RELEASE_KEY_PASSWORD`). Use an absolute keystore path. Compare the signing certificate with the last distributed APK using `apksigner verify --print-certs` before distribution. Verify a higher version code and an update without uninstalling on each target. Never substitute a new key.

No copy or destructive migration runs. Keep the production origin byte-for-byte in the KeyStore alias. The device reads the old encrypted SharedPreferences in place and only acknowledges queued entries for the same grant after HTTP success. A lost acknowledgement still relies on server idempotency (ADR 0014). A failed delivery retries on the next profiles load. The Robolectric fixture recreates the old encrypted slots, quality preferences and restart with a test AES key. Real KeyStore continuity, signing lineage, D-pad focus, touch, Back and Fire OS need the device checks in #1876 and #1867.

## Provenance and distribution

The Android application derives from [Finder TV at 45352e0](https://github.com/YgorPerez/finder-tv/tree/45352e0a47ee48fba4bebb700ef9e9854c1e79da), based on [Nuvio TV](https://github.com/NuvioMedia/NuvioTV). See LICENSE and NOTICE. Changes on 2026-12-15 under GPLv3:

- Adapted `core/profile/ProtectedProfilePreferences.kt`, `finder/api/FinderDeviceStore.kt` and `finder/watch/{FinderTracking,FinderWatch}.kt` to remove injection and preserve unreadable or unacknowledged records.
- Adapted `finder/play/{FinderPlayer,FinderStreamRanking,FinderPlaybackPlan}.kt` for device quality, audio and subtitle choices without the Compose navigation, stream providers or debrid credentials. Retained the full flavor's Finder foreground and the Apache-2.0 Gradle wrapper.
- The shared TypeScript and React Native Web UI is new. The web build does not import the GPL Kotlin code. React, React Native TV and Hermes declare MIT licenses. Gradle tooling is separate from the APK.

Distribute the combined Android app under GPLv3. Keep attribution, license text, change notices and warranty disclaimer. Alongside every download provide equivalent access at no extra charge to complete corresponding source for that exact build, including shared client, modifications, dependencies requiring source, lockfile and build/install scripts. Include installation information where GPLv3 section 6 requires it. Before publishing, check all packaged third-party licenses and notices, verify source availability for recipients even if this repository is private, and clear any incompatible distribution terms. A debug build is not release clearance.

## Android channels (#1866)

The permanent [stable APK](https://finder.temestudo.cloud/android/estavel/Finder.apk) and [test APK](https://finder.temestudo.cloud/android/teste/Finder.apk) have matching [stable](https://finder.temestudo.cloud/android/estavel/) and [test](https://finder.temestudo.cloud/android/teste/) history pages. A channel starts empty (404). The pages include earlier test builds and link each APK to its corresponding source. Both channels use one package, certificate and global sequence of increasing version codes. Changing back to stable waits for a newer stable build.

Run from this package with SDK build-tools 36.0.0. Bump both version fields in android/build.gradle. Build with the four original signing variables above in a private environment. Keep the keystore outside the checkout. Clear the signing environment before staging. Supply the trusted previous full APK and a separately reviewed complete source archive as described under Provenance. Never archive a working directory. The automated archive checks cannot establish completeness or detect every secret.

```sh
(cd android && ./gradlew assembleRelease)
node distribution/channels.ts test "$ROOT" "$PREVIOUS" android/build/outputs/apk/release/Finder-release.apk "$SOURCE_TAR_GZ"
# Only after separate approval for this exact tested version code
node distribution/channels.ts promote "$ROOT" "$PREVIOUS" "$CODE"
```

ROOT is a local distribution tree outside the checkout. Retain its numbered directories. For deployment, copy only the new numbered directory to /opt/filmes/android/ on the Finder host, then atomically replace only the approved relative symlink (teste or estavel) with its local target. Keep directories readable and traversable by Nginx. Do not follow links when copying. Verify versions.json, Finder.apk and source.tar.gz against the local hashes. No release is part of the website deploy.

Run `bash distribution/test.sh` to exercise both channels in a temporary directory with disposable keys. Its miniature signed packages test distribution only. Use the Android tests above for the legacy data fixture and the prompt. Before rollout, upgrade an installed full build without clearing storage, verify the paired Casa and quality settings, and confirm a pending viewing survives offline and syncs once after reconnection.
