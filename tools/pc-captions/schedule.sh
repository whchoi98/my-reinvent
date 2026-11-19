#!/usr/bin/env bash
# 2026 자막 수집을 6시간마다 실행하도록 crontab에 한 줄을 넣고 뺀다.
#
# 사용법:
#   ./schedule.sh install   예약을 켠다(이미 있으면 그 줄을 새 값으로 바꾼다)
#   ./schedule.sh remove    예약을 끈다(이 도구의 줄만 지운다)
#   ./schedule.sh status    예약 줄을 보여 준다
#
# 예약된 실행은 install을 실행한 때의 PATH를 쓴다. yt-dlp를 새 위치에 설치했다면 install을 다시 실행한다.
# 실행 기록은 이 폴더의 collect.log에 쌓인다.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
MARK="# my-reinvent captions"

# crontab을 읽어 CONTENT에 바이트 그대로 담는다. crontab이 아직 없으면 빈 것으로 본다.
read_crontab() {
  local tmp
  tmp="$(mktemp)"
  if LC_ALL=C crontab -l >"$tmp" 2>"$tmp.err"; then
    :
  elif grep -qi 'no crontab' "$tmp.err"; then
    : >"$tmp"
  else
    echo "crontab을 읽지 못했습니다: $(cat "$tmp.err")" >&2
    rm -f "$tmp" "$tmp.err"
    exit 1
  fi
  CONTENT="$(cat "$tmp"; printf x)"
  CONTENT="${CONTENT%x}"
  rm -f "$tmp" "$tmp.err"
}

# CONTENT에서 이 도구의 줄(MARK로 끝나는 줄)만 바꾸거나 뺀 결과를 RESULT에 담는다.
# $1이 install이면 첫 줄을 LINE으로 바꾸고 나머지 중복은 뺀다. 없으면 끝에 더한다. remove면 모두 뺀다.
# 다른 줄은 빈 줄과 마지막 줄바꿈의 유무까지 그대로 둔다.
FOUND=0
rewrite() {
  local rest="$CONTENT" line nl replaced=0
  RESULT=""
  FOUND=0
  while [ -n "$rest" ]; do
    if [[ "$rest" == *$'\n'* ]]; then
      line="${rest%%$'\n'*}"
      rest="${rest#*$'\n'}"
      nl=$'\n'
    else
      line="$rest"
      rest=""
      nl=""
    fi
    if [[ "$line" == *"$MARK" ]]; then
      FOUND=1
      if [ "$1" = install ] && [ "$replaced" -eq 0 ]; then
        RESULT+="$LINE$nl"
        replaced=1
      fi
      continue
    fi
    RESULT+="$line$nl"
  done
  if [ "$1" = install ] && [ "$replaced" -eq 0 ]; then
    if [ -n "$RESULT" ] && [[ "$RESULT" != *$'\n' ]]; then
      RESULT+=$'\n'
    fi
    RESULT+="$LINE"$'\n'
  fi
}

case "${1:-}" in
  install)
    # 큰따옴표, 퍼센트, 달러, 역따옴표, 줄바꿈이 있으면 crontab 줄이 깨진다.
    for pair in "폴더 경로:$DIR" "PATH:$PATH"; do
      label="${pair%%:*}"
      value="${pair#*:}"
      case "$value" in
        *'"'* | *'%'* | *'$'* | *'`'* | *$'\n'*)
          echo "$label에 큰따옴표, 퍼센트, 달러, 역따옴표, 줄바꿈 중 하나가 있어 예약할 수 없습니다." >&2
          exit 1
          ;;
      esac
    done
    LINE="0 */6 * * * PATH=\"$PATH\" YEAR=2026 \"$DIR/collect.sh\" >> \"$DIR/collect.log\" 2>&1 $MARK"
    read_crontab
    rewrite install
    printf '%s' "$RESULT" | crontab -
    echo "예약했습니다. 6시간마다 실행하고 기록은 $DIR/collect.log에 쌓습니다."
    ;;
  remove)
    read_crontab
    rewrite remove
    if [ "$FOUND" -eq 0 ]; then
      echo "예약이 없습니다."
      exit 0
    fi
    printf '%s' "$RESULT" | crontab -
    echo "예약을 껐습니다."
    ;;
  status)
    read_crontab
    found=0
    while IFS= read -r line || [ -n "$line" ]; do
      if [[ "$line" == *"$MARK" ]]; then
        printf '%s\n' "$line"
        found=1
      fi
    done <<<"$CONTENT"
    if [ "$found" -eq 0 ]; then
      echo "예약이 없습니다."
    fi
    ;;
  *)
    echo "사용법: ./schedule.sh install|remove|status" >&2
    exit 1
    ;;
esac
