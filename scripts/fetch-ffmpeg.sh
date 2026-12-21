#!/usr/bin/env bash
# Builds ffmpeg + ffprobe as small, static, LGPL-only binaries and puts them
# where Tauri expects its sidecars: src-tauri/binaries/<name>-<target-triple>.
#
# Why build instead of download: common prebuilt macOS builds are GPL
# (x264 etc.). The app is MIT, and ffmpeg may only ship as an LGPL build that
# runs as a separate program. This script guarantees that and checks it.
#
# Only what the app needs is enabled: audio decoders, demuxers for the
# supported formats, resampling and the WAV muxer for transcribing; for
# clips (#103) AAC in M4A, and on macOS video decoders with Apple's
# VideoToolbox H.264 encoder in MP4 (part of the system, no x264). No
# network, no other external libraries.
#
# Usage: scripts/fetch-ffmpeg.sh [--force]
set -euo pipefail

VERSION="9.1"
SHA256="1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433"
URL="https://ffmpeg.org/releases/ffmpeg-${VERSION}.tar.xz"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
OUT="$ROOT/src-tauri/binaries"
WORK="$ROOT/src-tauri/target/ffmpeg-build"
LICENSE_DIR="$ROOT/src-tauri/licenses/ffmpeg"

case "$TRIPLE" in
  *windows*) EXE=".exe" ;;
  *) EXE="" ;;
esac

if [[ "${1:-}" != "--force" && -x "$OUT/ffmpeg-$TRIPLE$EXE" && -x "$OUT/ffprobe-$TRIPLE$EXE" ]]; then
  echo "ffmpeg $VERSION für $TRIPLE ist schon vorhanden (--force baut neu)."
  exit 0
fi

mkdir -p "$WORK" "$OUT" "$LICENSE_DIR"
cd "$WORK"

if [[ ! -f "ffmpeg-$VERSION.tar.xz" ]]; then
  echo "Lade ffmpeg $VERSION …"
  curl -fsSLo "ffmpeg-$VERSION.tar.xz" "$URL"
fi
echo "$SHA256  ffmpeg-$VERSION.tar.xz" | shasum -a 256 -c -

rm -rf "ffmpeg-$VERSION"
tar xf "ffmpeg-$VERSION.tar.xz"
cd "ffmpeg-$VERSION"

AUDIO_DECODERS="aac,aac_latm,alac,mp3,mp3float,mp2,mp2float,opus,vorbis,flac,ac3,eac3,wmav1,wmav2,wmapro,amrnb,amrwb,gsm,pcm_*,adpcm_ima_wav,adpcm_ms"
DEMUXERS="mov,matroska,webm_dash_manifest,avi,mp3,wav,w64,aac,flac,ogg,ac3,eac3,amr,asf,caf,aiff"
PARSERS="aac,aac_latm,mpegaudio,opus,vorbis,flac,ac3,amr,gsm"
ENCODERS="pcm_s16le,aac"
MUXERS="wav,null,ipod"
FILTERS="aresample,aformat,anull,atrim,asetpts,aselect,volume"
PLATFORM=()

# Video clips (#103): only where VideoToolbox encodes H.264 for us.
case "$TRIPLE" in
  *apple-darwin*)
    DECODERS_VIDEO="h264,hevc,mpeg4,vp8,vp9,prores,mjpeg"
    PARSERS="$PARSERS,h264,hevc,mpeg4video,vp8,vp9,mjpeg"
    ENCODERS="$ENCODERS,h264_videotoolbox"
    MUXERS="$MUXERS,mp4"
    FILTERS="$FILTERS,trim,setpts,scale,format,null"
    PLATFORM=(--enable-videotoolbox --enable-decoder="$DECODERS_VIDEO")
    ;;
esac

./configure \
  --prefix="$WORK/install" \
  --disable-gpl --disable-nonfree --disable-version3 \
  --disable-autodetect --disable-network --disable-doc --disable-debug \
  --disable-shared --enable-static \
  --disable-everything \
  --disable-ffplay --enable-ffmpeg --enable-ffprobe \
  --enable-protocol=file,pipe \
  --enable-demuxer="$DEMUXERS" \
  --enable-decoder="$AUDIO_DECODERS" \
  --enable-parser="$PARSERS" \
  --enable-encoder="$ENCODERS" \
  --enable-muxer="$MUXERS" \
  --enable-filter="$FILTERS" \
  "${PLATFORM[@]}" \
  --enable-small

make -j"$(sysctl -n hw.ncpu 2>/dev/null || nproc)"

# The configuration must not contain GPL or nonfree parts.
# Without --prefix: it holds the local build path, which has no place in the app.
CONFIG="$(./ffmpeg -hide_banner -buildconf | grep -v -- '--prefix=')"
if grep -Eq -- "--enable-(gpl|nonfree|version3)" <<<"$CONFIG"; then
  echo "Abbruch: Die ffmpeg-Build enthält GPL- oder nonfree-Teile." >&2
  exit 1
fi
LICENSE_TEXT="$(./ffmpeg -hide_banner -L | tr '\n' ' ')"
grep -q "GNU Lesser General Public *License" <<<"$LICENSE_TEXT" || {
  echo "Abbruch: ffmpeg meldet keine LGPL-Lizenz." >&2
  exit 1
}

install -m 755 "ffmpeg$EXE" "$OUT/ffmpeg-$TRIPLE$EXE"
install -m 755 "ffprobe$EXE" "$OUT/ffprobe-$TRIPLE$EXE"

# License obligations (LGPL-2.1): text, exact version, where the source is.
cp COPYING.LGPLv2.1 "$LICENSE_DIR/COPYING.LGPLv2.1"
cat > "$LICENSE_DIR/README.md" <<EOF
# ffmpeg

Diese App enthält ffmpeg und ffprobe $VERSION als eigenständige Programme,
lizenziert unter der GNU Lesser General Public License 2.1 (siehe
COPYING.LGPLv2.1). Sie sind nicht in die App gelinkt.

- Quellcode dieser Version: $URL
- SHA-256: $SHA256
- Gebaut mit scripts/fetch-ffmpeg.sh im Repository
  https://github.com/ma6/wortlaut
- Konfiguration:

\`\`\`text
$CONFIG
\`\`\`
EOF

echo "Fertig: $OUT/ffmpeg-$TRIPLE$EXE, $OUT/ffprobe-$TRIPLE$EXE"
ls -lh "$OUT"
