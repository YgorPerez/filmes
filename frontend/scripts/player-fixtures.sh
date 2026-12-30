#!/usr/bin/env bash
# Run in an empty scratch directory. Recreate the short #5636 controls first.
set -eu
cat > fixture.ass <<'ASS'
[Script Info]
ScriptType: v4.00+
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,Test
ASS
for h in 1080 2160; do
  ffmpeg -v error -f lavfi -i "testsrc2=size=$((h*16/9))x$h:rate=12:duration=12" \
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=12 -i fixture.ass \
    -c:v libx265 -preset ultrafast -x265-params pools=2:frame-threads=1:keyint=12:log-level=error \
    -c:a ac3 -metadata:s:a:0 language=jpn -c:s ass -fflags +bitexact "$h.mkv"
  sed 's/00.00,0:00:10.00/01.00,0:00:05.00/;s/Test/INÍCIO/' fixture.ass > timed.ass
  echo 'Dialogue: 0,0:10:31.00,0:10:35.00,Default,,0,0,0,,CHEGADA' >> timed.ass
  ffmpeg -v error -stream_loop 54 -i "$h.mkv" \
    -f lavfi -i sine=frequency=440:sample_rate=48000:duration=660 \
    -f lavfi -i sine=frequency=880:sample_rate=48000:duration=660 -i timed.ass \
    -map 0:v -map 1:a -map 2:a -map 3:s -c:v copy -c:a ac3 -c:s ass \
    -metadata:s:a:0 language=jpn -disposition:a:0 original+default \
    -metadata:s:a:1 language=eng -disposition:a:1 dub \
    -metadata:s:s:0 language=por -metadata:s:s:0 title=PT-BR -fflags +bitexact "$h-long.mkv"
done
ffmpeg -v error -i 1080.mkv -vf scale=320:180 -c:v libvpx -deadline realtime -c:a libopus -fflags +bitexact control.webm
sha256sum *.mkv control.webm
# Diagnostic for MKV adapters on a browser without HEVC or AC-3 MSE.
ffmpeg -v error -i 1080.mkv -vf scale=320:180 -c:v libx264 -preset ultrafast -c:a aac -c:s copy -fflags +bitexact compatible.mkv
sha256sum compatible.mkv
