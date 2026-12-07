#!/bin/zsh
# App Store 스크린샷(문구 + 휴대폰 틀) 만들기.
# 원본 화면: appstore-screenshots/raw/*.png (시뮬레이터 iPhone 17 Pro Max, 1320x2868)
# 결과: appstore-screenshots/styled/ (6.9인치 1320x2868) · styled-6.3inch/ (1206x2622)
set -e
ROOT="${0:A:h:h}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
OUT="$ROOT/appstore-screenshots/styled"
OUT63="$ROOT/appstore-screenshots/styled-6.3inch"
mkdir -p "$OUT" "$OUT63"

# 파일이름|원본|작은 글씨|첫 줄|둘째 줄|아래 색
SHOTS=(
  "01-schools|06-schools.png|Four Steps! · 01|가고 싶은 학교를|찾아요|#E3ECF6"
  "02-school-detail|07-school-detail.png|Four Steps! · 01|날씨·지도·지원 조건|학교 정보를 한눈에|#E9EEF3"
  "03-credits|08b-credits-search.png|Four Steps! · 02|학점 인정 가능성,|근거까지 미리 확인해요|#E7EEDD"
  "04-prepare|09-prepare.png|Four Steps! · 03|국제처 일정에 맞춰|할 일을 챙겨 드려요|#E6EAF2"
  "05-journal|10-journal.png|Four Steps! · 04|교환 생활의 모든 날을|한 곳에 기록해요|#F3ECE2"
  "06-diary|11-diary.png|Four Steps! · 04|사진과 손글씨로|다이어리를 꾸며요|#F4E9EA"
  "07-mysteps|12-mysteps.png|Four Steps! · 04|교환 기간 동안 했던|여행들을 기록해요|#DCEBF8"
)
[[ -n "$EXTRA_SHOTS" ]] && SHOTS+=("${(@f)EXTRA_SHOTS}")

enc() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$1"; }

for row in "${SHOTS[@]}"; do
  IFS='|' read -r name src eyebrow l1 l2 tint <<< "$row"
  [[ -f "$ROOT/appstore-screenshots/raw/$src" ]] || { echo "skip $name ($src 없음)"; continue; }
  url="file://$ROOT/tools/store-shot.html?img=$(enc ../appstore-screenshots/raw/$src)&eyebrow=$(enc $eyebrow)&line1=$(enc $l1)&line2=$(enc $l2)&tint=$(enc $tint)"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --window-size=440,956 --force-device-scale-factor=3 --virtual-time-budget=3000 \
    --screenshot="$OUT/$name.png" "$url" >/dev/null 2>&1
  sips -z 2622 1206 "$OUT/$name.png" --out "$OUT63/$name.png" >/dev/null
  echo "$name $(sips -g pixelWidth -g pixelHeight "$OUT/$name.png" | awk '/pixel/{printf $2" "}')"
done
