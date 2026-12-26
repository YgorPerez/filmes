#!/usr/bin/env bash
# Starts an emulator on a GitHub runner, with KVM and no GPU, and waits for it.
set -euo pipefail
kind=${1:-phone}
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules > /dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
ls -l /dev/kvm; nproc; free -g | sed -n 2p; grep -m1 'model name' /proc/cpuinfo
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-34;default;x86_64'
# A real Android TV system, which exists for 32 bits only: the app is built for x86 then.
[ "$kind" != androidtv ] || image='system-images;android-34;android-tv;x86'
(yes || true) | sdkmanager --licenses > /dev/null 2>&1 || true
(yes || true) | sdkmanager 'emulator' 'platform-tools' "$image" > /tmp/sdk.log 2>&1 || { tail -c 2000 /tmp/sdk.log; exit 1; }
echo no | avdmanager create avd -n measure -k "$image" -d "$([ $kind = androidtv ] && echo tv_1080p || echo pixel_6)" --force | tail -1
ini="$HOME/.android/avd/measure.avd/config.ini"
sed -i -E '/^(hw.ramSize|hw.lcd|hw.cpu.ncore|disk.dataPartition.size|hw.keyboard|vm.heapSize)/d' "$ini"
if [ "$kind" != phone ]; then size='hw.lcd.width=1920
hw.lcd.height=1080
hw.lcd.density=320'; else size='hw.lcd.width=1080
hw.lcd.height=2340
hw.lcd.density=440'; fi
printf '%s\nhw.ramSize=4096\nhw.cpu.ncore=2\nvm.heapSize=512\ndisk.dataPartition.size=4G\nhw.keyboard=yes\n' "$size" >> "$ini"
[ "$kind" != tv ] || EMULATOR_ARGS="${EMULATOR_ARGS:-} -writable-system"
nohup emulator -avd measure -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -accel on ${EMULATOR_ARGS:-} > /tmp/emulator.log 2>&1 &
sleep 5; pgrep -f 'avd measure' > /dev/null || { cat /tmp/emulator.log; exit 1; }
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done' || { tail -40 /tmp/emulator.log; exit 1; }
adb root > /dev/null; sleep 2; adb wait-for-device
# The same x86_64 system says it is a television: what `UiModeManager` and React Native's `Platform.isTV` read.
if [ "$kind" = tv ]; then
  adb shell avbctl disable-verification || true
  adb reboot; sleep 5; timeout 200 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
  adb root > /dev/null; sleep 2; adb wait-for-device; adb remount
  echo '<permissions><feature name="android.hardware.type.television"/><feature name="android.software.leanback"/></permissions>' > /tmp/tv.xml
  adb push /tmp/tv.xml /system/etc/permissions/tv.xml; adb shell 'chmod 644 /system/etc/permissions/tv.xml'
  # The phone's system bars and lock screen do not run on a television: they stopped over and over and the screen stayed black.
  adb shell 'locksettings set-disabled true; pm disable-user --user 0 com.android.systemui'
  adb reboot; sleep 5; timeout 200 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
  adb root > /dev/null; sleep 2; adb wait-for-device
  adb shell 'pm list features | grep -E "television|leanback"; dumpsys uimode | head -12'
fi
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings get global $scale; done
adb shell settings put system screen_off_timeout 2147483647
adb shell svc power stayon true
adb shell input keyevent 82
adb shell 'getprop ro.product.cpu.abi; getprop ro.build.version.release; wm size; wm density; nproc'
adb shell 'ls /system/bin/atrace /system/bin/perfetto; atrace --list_categories | head -40'
grep -iE 'kvm|gpu|error|GL ' /tmp/emulator.log | head -10 || true
