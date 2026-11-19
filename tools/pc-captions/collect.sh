#!/usr/bin/env bash
# re:Invent 세션 영상의 영어 자막만 받는다. 영상 파일은 받지 않는다.
#
# 사용법:
#   ./collect.sh        아직 받지 않은 영상 전부
#   ./collect.sh 3      아직 받지 않은 영상 중 앞에서 3개만 (시험용)
#   YEAR=2026 ./collect.sh   2026 영상. 목록을 사이트에서 받고, 자막을 올린다.
#
# 환경 변수(선택):
#   YEAR     2025(기본) 또는 2026
#   LIST     영상 주소 목록 파일 (기본 video-urls-2025.txt, 2026은 video-urls-2026.txt)
#   OUT      자막을 쓸 폴더 (기본 captions, 2026은 captions-2026)
#   ZIP      결과 압축 파일 이름 (기본 captions-2025.zip, 2026은 captions-2026.zip)
#   COOKIES  YouTube 로그인 쿠키 파일. 봇 확인에 막힐 때만 쓴다.
#   SITE     2026: 사이트 주소(https://로 시작). 없으면 site.txt의 첫 줄
#   BUCKET   2026: 자막을 올릴 버킷 이름. 없으면 bucket.txt의 첫 줄
set -euo pipefail
cd "$(dirname "$0")"

YEAR="${YEAR:-2025}"
case "$YEAR" in
  2025)
    LIST="${LIST:-video-urls-2025.txt}"
    OUT="${OUT:-captions}"
    ZIP="${ZIP:-captions-2025.zip}"
    ;;
  2026)
    LIST="${LIST:-video-urls-2026.txt}"
    OUT="${OUT:-captions-2026}"
    ZIP="${ZIP:-captions-2026.zip}"
    ;;
  *)
    echo "YEAR는 2025 또는 2026이어야 합니다." >&2
    exit 1
    ;;
esac
LIMIT="${1:-0}"

# 파일의 첫 줄에서 앞뒤 공백과 줄바꿈 문자를 뺀 값을 돌려준다.
first_line() {
  local line=""
  [ -f "$1" ] && IFS= read -r line <"$1" || true
  line="${line%$'\r'}"
  line="${line#"${line%%[![:space:]]*}"}"
  line="${line%"${line##*[![:space:]]}"}"
  printf '%s' "$line"
}

if [ -x "./yt-dlp" ]; then
  YTDLP="./yt-dlp"
elif command -v yt-dlp >/dev/null 2>&1; then
  YTDLP="yt-dlp"
else
  echo "yt-dlp를 찾지 못했습니다. README.md의 '준비'를 따라 설치한 뒤 다시 실행하세요." >&2
  exit 1
fi
if [ "$YEAR" = "2026" ]; then
  SITE="${SITE:-$(first_line site.txt)}"
  if [ -z "$SITE" ]; then
    echo "사이트 주소가 없습니다. SITE 환경 변수에 주소를 주거나 이 폴더의 site.txt 첫 줄에 적으세요." >&2
    exit 1
  fi
  SITE="${SITE%/}"
  case "$SITE" in
    https://* | http://127.0.0.1 | http://127.0.0.1[:/]* | http://localhost | http://localhost[:/]*) ;;
    *)
      echo "사이트 주소는 https://로 시작해야 합니다." >&2
      exit 1
      ;;
  esac
  # 서버가 정한 자막 대기 목록을 매번 새로 받는다.
  if ! curl -fsS --max-time 30 -o "$LIST.tmp" "$SITE/data/2026/captions-needed.txt"; then
    rm -f "$LIST.tmp"
    echo "목록을 받지 못했습니다. 영상이 아직 없거나 주소가 틀렸습니다."
    exit 0
  fi
  mv -f "$LIST.tmp" "$LIST"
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

if [ "$YEAR" = "2026" ] && [ "$total" -eq 0 ]; then
  exit 0
fi

got=0
while IFS= read -r url || [ -n "$url" ]; do
  url="${url%$'\r'}"
  [ -z "$url" ] && continue
  if has_caption "${url##*v=}"; then
    got=$((got + 1))
  fi
done <"$LIST"
echo "자막을 받은 영상: ${got} / ${total}"

uploaded=0
if [ "$YEAR" = "2026" ] && [ "$got" -gt 0 ]; then
  BUCKET="${BUCKET:-$(first_line bucket.txt)}"
  if command -v aws >/dev/null 2>&1 && [ -n "$BUCKET" ]; then
    # aws의 오류 문구에는 버킷 이름이 들어갈 수 있어 출력하지 않는다.
    if aws s3 sync "$OUT/" "s3://$BUCKET/inbox/captions/2026/" \
      --exclude "*" --include "*.json3" --only-show-errors >/dev/null 2>&1; then
      uploaded=1
      echo "자막을 올렸습니다. 폴더의 자막 파일: $(find "$OUT" -maxdepth 1 -name '*.json3' | wc -l | tr -d ' ')개"
    else
      echo "올리지 못했습니다. 자격 증명과 네트워크를 확인하세요. 압축 파일을 만듭니다."
    fi
  else
    echo "aws 명령이나 버킷 이름이 없어 올리지 않습니다. 압축 파일을 만듭니다."
  fi
fi

if [ "$got" -gt 0 ] && [ "$uploaded" -eq 0 ]; then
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
