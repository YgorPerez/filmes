# Native captures of #4672

Qualidade in the Android app's player, drawn by the real `ViewingActivity` in a
JVM with Robolectric's native graphics: no emulator and no device. The steps
are the same on both commits, and every source is simulated.

- `*-1-start`: 720p plays and nothing was picked.
- `*-2-1080p-preparing`: 1080p was picked, and the debrid still prepares it.
- `*-3-480p-refused`: then 480p was picked, and its only copy was refused. The
  new pick asks again, so 1080p is no longer said to be in preparation.
- `phone-upright`, `phone-sideways` and `tv` (Fire TV, with the remote's focus).

They do not prove a device's fonts, its video surface (black here), nor how it
renders or behaves in real playback. The theme is Android's Material with no
title bar, in place of the app's, which the module does not have in its tests.
