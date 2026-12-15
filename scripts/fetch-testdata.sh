#!/usr/bin/env bash
# Downloads test recordings into testdata/ (gitignored, never commit them).
#
# Both sources are interviews with two speakers, published on YouTube under
# Creative Commons Attribution (CC BY). Attribution is written to
# testdata/README.md.
#
# Needs yt-dlp (brew install yt-dlp) and the ffmpeg sidecar
# (scripts/fetch-ffmpeg.sh) for the short WAV excerpts.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/testdata"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
FFMPEG="$ROOT/src-tauri/binaries/ffmpeg-$TRIPLE"

command -v yt-dlp >/dev/null || { echo "yt-dlp fehlt: brew install yt-dlp" >&2; exit 1; }
[[ -x "$FFMPEG" ]] || { echo "ffmpeg-Sidecar fehlt: scripts/fetch-ffmpeg.sh" >&2; exit 1; }
mkdir -p "$DIR"
cd "$DIR"

# name | YouTube id | excerpt start (s) | excerpt length (s) | description
SOURCES=(
  "de-interview|Kkx9PlsfPGg|120|240|Interview mit Mille Petrozza (Deutsch, 1993), Kanal „Video Stock Archives“"
  "en-interview|k4715CJ0Ii8|30|240|IELTS speaking test (English), channel “IELTS Advantage”"
)

fetch() {
  local name="$1" id="$2"
  local url="https://www.youtube.com/watch?v=$id"
  if [[ ! -f "$name.m4a" ]]; then
    echo "Lade $name …"
    yt-dlp -q --no-playlist -f "140/bestaudio[ext=m4a]" -o "$name.%(ext)s" "$url"
  fi
}

excerpt() {
  local name="$1" start="$2" length="$3"
  [[ -f "$name-excerpt.wav" ]] && return
  "$FFMPEG" -hide_banner -loglevel error -nostdin -y -ss "$start" -t "$length" -i "$name.m4a" \
    -vn -ac 1 -ar 16000 -c:a pcm_s16le "$name-excerpt.wav"
}

{
  echo "# Testdaten"
  echo
  echo "Nicht einchecken. Erzeugt von scripts/fetch-testdata.sh."
  echo "Lizenz der Quellen: Creative Commons Attribution (CC BY)."
  echo
} > README.md

for entry in "${SOURCES[@]}"; do
  IFS="|" read -r name id start length description <<<"$entry"
  fetch "$name" "$id"
  excerpt "$name" "$start" "$length"
  echo "- \`$name.m4a\`, Ausschnitt \`$name-excerpt.wav\` ab ${start} s, ${length} s: $description, https://www.youtube.com/watch?v=$id" >> README.md
done

# A video without sound (for the "no audio track" error) and a short video
# with sound, both from the English source.
if [[ ! -f "video-no-audio.mp4" ]]; then
  yt-dlp -q --no-playlist -f "bestvideo[ext=mp4][height<=240]" -o "video-no-audio.%(ext)s" \
    "https://www.youtube.com/watch?v=k4715CJ0Ii8"
fi
if [[ ! -f "video-with-audio.mp4" ]]; then
  yt-dlp -q --no-playlist -f "18/best[ext=mp4][height<=360][acodec!=none]" -o "video-with-audio.%(ext)s" \
    "https://www.youtube.com/watch?v=k4715CJ0Ii8"
fi
echo "- \`video-no-audio.mp4\`, \`video-with-audio.mp4\`: aus k4715CJ0Ii8 (CC BY)" >> README.md

# Two languages in one recording (#27): 20 s blocks, German and English in
# turn, three of each, from the two interviews above.
if [[ ! -f "mixed-interview.wav" ]]; then
  # The slim ffmpeg knows no concat filter and no raw PCM format: cut WAV
  # pieces with a plain 44-byte header, join their samples behind the first
  # header and let ffmpeg rewrite it with the right length.
  parts="$(mktemp -d)"
  n=0
  for piece in "de-interview 120" "en-interview 30" "de-interview 140" \
               "en-interview 50" "de-interview 160" "en-interview 70"; do
    read -r source start <<< "$piece"
    "$FFMPEG" -hide_banner -loglevel error -nostdin -y -ss "$start" -t 20 \
      -i "$source.m4a" -vn -ac 1 -ar 16000 -c:a pcm_s16le -map_metadata -1 \
      -bitexact "$parts/$n.wav"
    n=$((n + 1))
  done
  head -c 44 "$parts/0.wav" > "$parts/all.wav"
  for n in 0 1 2 3 4 5; do tail -c +45 "$parts/$n.wav" >> "$parts/all.wav"; done
  "$FFMPEG" -hide_banner -loglevel error -nostdin -y -ignore_length 1 \
    -i "$parts/all.wav" -c:a pcm_s16le -map_metadata -1 -bitexact mixed-interview.wav
  rm -r "$parts"
fi
echo "- \`mixed-interview.wav\`: je 20 s abwechselnd aus de-interview (ab 120 s) und en-interview (ab 30 s), sechs Blöcke, Deutsch zuerst (CC BY)" >> README.md

# Not a recording at all, for the "unreadable" error.
printf 'kein Video\n' > broken.mp4

ls -lh "$DIR"
