# Finder client

Run `pnpm install --frozen-lockfile` from the root. With JDK 21, Android SDK 36 and `ANDROID_HOME` set, run `pnpm --filter @filmes/finder apk`. The single debug APK is in `android/build/outputs/apk/debug/`. Gradle bundles the JS with Metro. No development server is needed. The TV renderer requires React 19.1.0. Metro resolves that copy only on Android. The site uses its own React and the web adapter, without importing the Android entry or native dependencies.

The site keeps its loaders, session, links, virtualized grid and design system. The device uses the Casa API (ADR 0014). Grant and poll tokens stay in Kotlin. Pair using the code on the screen and confirm on a personal device. Open a profile for its first populated shelf. Back returns to the shelf, then the profiles. On Android TV or Fire TV, confirm the receiver checkbox during pairing, then choose “Assistir nesta TV” on the film. The native player resolves through #1874. Use a fixture deployment configured with authorized media. On a paired phone choose “Controlar uma TV” above the shelf, or open the Casa in a browser. Match the four characters on the TV before approving. “Controles” disconnects a sender, “Trocar filme” keeps approvals, and Back or “Sair” ends the viewing. A grant from before #1875 needs a new pairing to receive commands. The in-place device check belongs to #1876.

## Upgrade

The old full flavor used `cloud.temestudo.finder`, version code 1085. Debug keeps the old `.debug` suffix. Release uses the same four environment variables as the fork (`FINDER_RELEASE_STORE_FILE`, `FINDER_RELEASE_STORE_PASSWORD`, `FINDER_RELEASE_KEY_ALIAS`, `FINDER_RELEASE_KEY_PASSWORD`). Use an absolute keystore path. Compare the signing certificate with the last distributed APK using `apksigner verify --print-certs` before distribution. Verify a higher version code and an update without uninstalling on each target. Never substitute a new key.

No copy or destructive migration runs. Keep the production origin byte-for-byte in the KeyStore alias. The device reads the old encrypted SharedPreferences in place and only acknowledges queued entries for the same grant after HTTP success. A lost acknowledgement still relies on server idempotency (ADR 0014). A failed delivery retries on the next profiles load. The Robolectric fixture recreates the old encrypted slots, quality preferences and restart with a test AES key. Real KeyStore continuity, signing lineage, D-pad focus, touch, Back and Fire OS need the device checks in #1876 and #1867.

## Provenance and distribution

The Android application derives from [Finder TV at 45352e0](https://github.com/YgorPerez/finder-tv/tree/45352e0a47ee48fba4bebb700ef9e9854c1e79da), based on [Nuvio TV](https://github.com/NuvioMedia/NuvioTV). See LICENSE and NOTICE. Changes on 2026-12-15 under GPLv3:

- Adapted `core/profile/ProtectedProfilePreferences.kt`, `finder/api/FinderDeviceStore.kt` and `finder/watch/{FinderTracking,FinderWatch}.kt` to remove injection and preserve unreadable or unacknowledged records.
- Adapted `finder/play/{FinderPlayer,FinderStreamRanking,FinderPlaybackPlan}.kt` for device quality, audio and subtitle choices without the Compose navigation, stream providers or debrid credentials. Retained the full flavor's Finder foreground and the Apache-2.0 Gradle wrapper.
- The shared TypeScript and React Native Web UI is new. The web build does not import the GPL Kotlin code. React, React Native TV and Hermes declare MIT licenses. Gradle tooling is separate from the APK.

Distribute the combined Android app under GPLv3. Keep attribution, license text, change notices and warranty disclaimer. Alongside every download provide equivalent access at no extra charge to complete corresponding source for that exact build, including shared client, modifications, dependencies requiring source, lockfile and build/install scripts. Include installation information where GPLv3 section 6 requires it. Before publishing, check all packaged third-party licenses and notices, verify source availability for recipients even if this repository is private, and clear any incompatible distribution terms. A debug build is not release clearance.
