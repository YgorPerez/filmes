# Prototype #1936: torrent engine inside the Finder APK

Throwaway. Nothing here merges. Findings are on issue #1936.

- Engine: rivulet-engine v0.34.0 (the project formerly named stremio-server-go,
  `github.com/rivulet-kodi/rivulet-engine`, MIT), built in library mode
  (`-buildmode=c-shared`) as `librivulet-engine.so`.
- `engine_jni.c`: JNI shim over its C ABI (`ServerStart`, `ServerStop`, `ServerVersion`).
- `build-native.sh`: builds both into `packages/finder/android/src/main/jniLibs/<abi>/`
  (gitignored; 25 to 29 MB per ABI). Needs Go 1.27.4+ and NDK r27.
- `TorrentProtoActivity`: starts the engine on 127.0.0.1:11470, creates the
  Sintel torrent (Blender, CC BY), plays file 5 in Media3 ExoPlayer, seeks to
  70% and back to 10%, and logs timings and memory under logcat tag `T1936`.

Build and run:

```sh
prototypes/1936-torrent-engine/build-native.sh <rivulet-engine checkout>
cd packages/finder/android && ./gradlew assembleDebug -x bundleFinder
adb install --abi x86_64 build/outputs/apk/debug/Finder-debug.apk
adb shell am start -n cloud.temestudo.finder.debug/cloud.temestudo.finder.TorrentProtoActivity \
  --el ram 67108864          # RAM piece cache budget; --el ram 0 --el disk <bytes> for disk mode
adb logcat -s T1936
```

`-x bundleFinder` skips the Metro bundle: the React Native screens are absent,
the prototype activity is native.

## arm64 under the emulator's translator (Berberis)

The API 36 x86_64 image runs arm64 apps through Berberis, which advertises
HWCAPs it does not execute. Go's runtime reads `MIDR_EL1` when HWCAP_CPUID is
set and uses SHA1/SHA2/AES/CRC32/DIT/SB instructions when their bits are set, so
any Go arm64 binary dies with SIGILL there. Real arm64 kernels trap the MIDR read
and execute those instructions. The emulator run used a patched Go toolchain copy
where `internal/cpu/cpu_arm64_hwcap.go` sets those `ARM64.Has*` flags to false,
plus `-tags noasm,purego`. Production builds use the stock toolchain.
