#!/usr/bin/env bash
# PROTOTYPE (#3158). The clips with their frame number in the picture: ten
# boxes along the top, the first the lowest bit. clips.sh <folder>
set -euo pipefail
mkdir -p "$1"; cd "$1"
gen() { # width height bitrate name keyint noise seconds preset
  local w=$1 h=$2 b=$(($1 / 20)) v=""
  for k in 0 1 2 3 4 5 6 7 8 9; do
    v+=",drawbox=x=$((b * k * 2)):y=0:w=$b:h=$b:color=black:t=fill"
    v+=",drawbox=x=$((b * k * 2)):y=0:w=$b:h=$b:color=white:t=fill:enable='gte(mod(n,pow(2,$((k + 1)))),pow(2,$k))'"
  done
  ffmpeg -y -v error -f lavfi -i "testsrc2=s=${w}x${h}:r=24:d=$7" \
    -f lavfi -i "sine=f=440:r=48000:d=$7" -f lavfi -i "sine=f=880:r=48000:d=$7" \
    -filter_complex "[0:v]noise=alls=$6:allf=t,format=yuv420p10le$v,setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc[v]" \
    -map "[v]" -map 1:a -map 2:a -c:v libx265 -preset "$8" -b:v "$3" -pix_fmt yuv420p10le \
    -x265-params "log-level=error:keyint=$5:min-keyint=$5:scenecut=0:hdr10=1:repeat-headers=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc" \
    -c:a aac -ac 2 -metadata:s:a:0 language=eng -metadata:s:a:1 language=ger "$4"
}
gen 640 360 1500k count-360.mkv 48 12 40 fast
gen 1920 1080 8000k count-1080.mkv 48 12 40 "${FAST:-fast}"
[ -n "${ALL:-}" ] || exit 0
gen 1920 1080 8000k count-1080-long.mkv 240 12 40 fast
gen 640 360 600k count-8min.mkv 48 0 480 veryfast
