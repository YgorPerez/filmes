#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
mkdir -p build/assets
cd build
espeak-ng -v en -w original.wav 'Original audio. One two three.'
printf '1\n00:00:00,100 --> 00:10:09,900\nÁudio original. Um, dois, três.\n' > caption.srt
encode() { ffmpeg -nostdin -loglevel error -y "$@"; }
encode -f lavfi -i testsrc=size=1280x720:rate=24 -t 10 -pix_fmt yuv420p \
  -c:v libx264 -threads 2 -preset veryfast -crf 32 -g 48 loop.mp4
encode -stream_loop 60 -i loop.mp4 -f lavfi -i anullsrc=r=44100:cl=mono \
  -stream_loop -1 -i original.wav -i caption.srt -t 610 -map 0:v -map 1:a -map 2:a -map 3:s \
  -metadata:s:a:0 language=por -metadata:s:a:1 language=eng -metadata:s:s:0 language=por \
  -disposition:a:0 default -disposition:a:1 0 -c:v copy -c:a aac -b:a 40k -c:s srt assets/original.mkv
for mode in uncaptained rejected; do
  audio=0:a:1
  if [ "$mode" = rejected ]; then audio=0:a:0; fi
  encode -i assets/original.mkv -map 0:v -map "$audio" -c copy -t 30 "assets/$mode.mkv"
done
sha256sum assets/*.mkv
