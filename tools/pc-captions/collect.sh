#!/usr/bin/env bash
# re:Invent 세션 영상의 영어 자막만 받는다. 영상 파일은 받지 않는다.
#
# 사용법:
#   ./collect.sh        아직 받지 않은 영상 전부
#   ./collect.sh 3      아직 받지 않은 영상 중 앞에서 3개만 (시험용)
#
# 환경 변수(선택):
#   LIST     영상 주소 목록 파일 (기본 video-urls-2025.txt)
#   OUT      자막을 쓸 폴더 (기본 captions)
#   ZIP      결과 압축 파일 이름 (기본 captions-2025.zip)
#   COOKIES  YouTube 로그인 쿠키 파일. 봇 확인에 막힐 때만 쓴다.
set -euo pipefail
cd "$(dirname "$0")"

LIST="${LIST:-video-urls-2025.txt}"
OUT="${OUT:-captions}"
ZIP="${ZIP:-captions-2025.zip}"
LIMIT="${1:-0}"

if [ -x "./yt-dlp" ]; then
  YTDLP="./yt-dlp"
elif command -v yt-dlp >/dev/null 2>&1; then
  YTDLP="yt-dlp"
else
  echo "yt-dlp를 찾지 못했습니다. README.md의 '준비'를 따라 설치한 뒤 다시 실행하세요." >&2
  exit 1
fi
if [ ! -f "$LIST" ]; then
  echo "$LIST 파일이 없습니다." >&2
  exit 1
fi
case "$LIMIT" in
  '' | *[!0-9]*)
    echo "개수는 숫자로 주세요. 예: ./collect.sh 3" >&2
    exit 1
    ;;
esac

mkdir -p "$OUT"

# 영상 ID에 해당하는 자막 파일(<ID>.<언어>.json3)이 하나라도 있으면 받은 것으로 본다.
has_caption() {
  compgen -G "$OUT/$1.*.json3" >/dev/null
}

todo="$OUT/.todo.txt"
: >"$todo"
total=0
pending=0
while IFS= read -r url || [ -n "$url" ]; do
  url="${url%$'\r'}"
  [ -z "$url" ] && continue
  total=$((total + 1))
  id="${url##*v=}"
  if has_caption "$id"; then
    continue
  fi
  if [ "$LIMIT" -eq 0 ] || [ "$pending" -lt "$LIMIT" ]; then
    printf '%s\n' "$url" >>"$todo"
    pending=$((pending + 1))
  fi
done <"$LIST"

if [ "$pending" -eq 0 ]; then
  echo "새로 받을 영상이 없습니다."
else
  echo "자막을 받을 영상: ${pending}개 (전체 ${total}개)"
  args=(
    --skip-download
    --write-subs --write-auto-subs
    --sub-langs "en.*" --sub-format json3
    --ignore-no-formats-error --ignore-errors --no-overwrites
    --sleep-requests 1 --sleep-subtitles 1
    --extractor-retries 3
    -o "$OUT/%(id)s.%(ext)s"
    -a "$todo"
  )
  # deno가 없고 node가 있으면 node를 JavaScript 실행 환경으로 쓴다.
  if "$YTDLP" --help 2>/dev/null | grep -q -- '--js-runtimes' &&
    ! command -v deno >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
    args+=(--js-runtimes node)
  fi
  if [ -n "${COOKIES:-}" ]; then
    args+=(--cookies "$COOKIES")
  fi
  # 일부 영상이 실패해도 요약과 압축까지 진행한다.
  "$YTDLP" "${args[@]}" || true
fi
rm -f "$todo"

got=0
while IFS= read -r url || [ -n "$url" ]; do
  url="${url%$'\r'}"
  [ -z "$url" ] && continue
  if has_caption "${url##*v=}"; then
    got=$((got + 1))
  fi
done <"$LIST"
echo "자막을 받은 영상: ${got} / ${total}"

if [ "$got" -gt 0 ]; then
  rm -f "$ZIP"
  if command -v zip >/dev/null 2>&1; then
    (cd "$OUT" && zip -q -r "../$ZIP" . -i '*.json3')
  else
    ZIP="${ZIP%.zip}.tar.gz"
    rm -f "$ZIP"
    tar -czf "$ZIP" -C "$OUT" .
  fi
  echo "결과 파일: $(pwd)/$ZIP"
fi
if [ "$got" -lt "$total" ]; then
  echo "아직 못 받은 영상이 있습니다. 같은 명령을 다시 실행하면 남은 것만 받습니다."
fi
