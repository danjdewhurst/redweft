#!/bin/sh
# Recreate public/track.webm in an empty directory. Both inputs are synthetic.
set -eu
ffmpeg -nostdin -n -hide_banner -loglevel error \
  -f lavfi -i 'color=0x123841:s=640x300:r=15:d=30' \
  -f lavfi -i 'color=0xff815a:s=60x60:r=15,format=yuva420p,
    geq=lum=lum(X\,Y):cb=cb(X\,Y):cr=cr(X\,Y):a=clip(30-hypot(X-29.5\,Y-29.5)\,0\,1)*255' \
  -filter_complex '
    [0]drawbox=x=0:y=125:w=640:h=2:c=0x548282:t=fill,
       drawgrid=w=40:h=300:t=1:c=0x709e99@0.22[track];
    [track][1]overlay=x=30+520*abs(mod(t/5+1\,2)-1):y=96:shortest=1,
       drawbox=x=150:y=58:w=20:h=136:c=0xe3eabb:t=fill,
       drawbox=x=310:y=58:w=20:h=136:c=0xe3eabb:t=fill,
       drawbox=x=470:y=58:w=20:h=136:c=0xe3eabb:t=fill' \
  -an -c:v libvpx-vp9 -threads 1 -speed 4 -b:v 0 -crf 28 -fflags +bitexact -flags:v +bitexact track.webm
