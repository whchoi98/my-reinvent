#!/usr/bin/env bash
# 2026 자막 수집을 6시간마다 실행하도록 crontab에 한 줄을 넣고 뺀다.
#
# 사용법:
#   ./schedule.sh install   예약을 켠다(이미 있으면 그대로 둔다)
#   ./schedule.sh remove    예약을 끈다(이 도구의 줄만 지운다)
#   ./schedule.sh status    예약 줄을 보여 준다
#
# 실행 기록은 이 폴더의 collect.log에 쌓인다.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
MARK="# my-reinvent captions"

case "$DIR" in
  *'"'* | *'%'* | *$'\n'*)
    echo "폴더 경로에 따옴표, 퍼센트, 줄바꿈이 있어 예약할 수 없습니다. 다른 폴더로 옮긴 뒤 다시 실행하세요." >&2
    exit 1
    ;;
esac

LINE="0 */6 * * * YEAR=2026 \"$DIR/collect.sh\" >> \"$DIR/collect.log\" 2>&1 $MARK"

# 현재 crontab을 읽는다. crontab이 아직 없으면 빈 것으로 본다.
current() {
  local out
  if out="$(crontab -l 2>&1)"; then
    printf '%s\n' "$out"
  elif printf '%s' "$out" | grep -qi 'no crontab'; then
    return 0
  else
    echo "crontab을 읽지 못했습니다: $out" >&2
    return 1
  fi
}

# 이 도구의 줄만 뺀 나머지
others() {
  current | grep -vF -- "$MARK" || true
}

case "${1:-}" in
  install)
    existing="$(current)"
    if printf '%s\n' "$existing" | grep -qF -- "$MARK"; then
      echo "이미 예약되어 있습니다."
      exit 0
    fi
    { [ -n "$existing" ] && printf '%s\n' "$existing"; printf '%s\n' "$LINE"; } | crontab -
    echo "예약했습니다. 6시간마다 실행하고 기록은 $DIR/collect.log에 쌓습니다."
    ;;
  remove)
    existing="$(current)"
    if ! printf '%s\n' "$existing" | grep -qF -- "$MARK"; then
      echo "예약이 없습니다."
      exit 0
    fi
    rest="$(others)"
    if [ -n "$rest" ]; then
      printf '%s\n' "$rest" | crontab -
    else
      printf '' | crontab -
    fi
    echo "예약을 껐습니다."
    ;;
  status)
    found="$(current | grep -F -- "$MARK" || true)"
    if [ -n "$found" ]; then
      printf '%s\n' "$found"
    else
      echo "예약이 없습니다."
    fi
    ;;
  *)
    echo "사용법: ./schedule.sh install|remove|status" >&2
    exit 1
    ;;
esac
