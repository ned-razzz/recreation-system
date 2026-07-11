#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ppt_dir="$repo_root/src/recreation_ppt"
output_pdf="$repo_root/recreation_ppt.pdf"
chrome_bin="${CHROME:-}"
page_width_in="16"
page_height_in="9"
slide_width_px="1920"
slide_height_px="1080"
keep_temp=0

usage() {
  cat <<'EOF'
Usage: scripts/export_recreation_ppt_pdf.sh [options]

Convert recreation_ppt HTML slides to a 16:9 PDF using local Chrome/Chromium.

Options:
  -o, --output PATH        Output PDF path. Relative paths use the repo root.
      --ppt-dir PATH       Presentation directory. Default: src/recreation_ppt
      --chrome PATH        Chrome/Chromium executable. Auto-detected by default.
      --page-width-in N    PDF page width in inches. Default: 16
      --page-height-in N   PDF page height in inches. Default: 9
      --slide-width-px N   Slide viewport width in CSS pixels. Default: 1920
      --slide-height-px N  Slide viewport height in CSS pixels. Default: 1080
      --keep-temp          Keep generated temporary files for debugging.
  -h, --help               Show this help.
EOF
}

resolve_from_root() {
  local path="$1"
  case "$path" in
    /*) printf '%s\n' "$path" ;;
    *) printf '%s\n' "$repo_root/$path" ;;
  esac
}

find_chrome() {
  if [[ -n "$chrome_bin" ]]; then
    if [[ -x "$chrome_bin" ]]; then
      printf '%s\n' "$chrome_bin"
      return 0
    fi
    if command -v "$chrome_bin" >/dev/null 2>&1; then
      command -v "$chrome_bin"
      return 0
    fi
    printf 'error: Chrome executable not found: %s\n' "$chrome_bin" >&2
    return 1
  fi

  local candidate
  for candidate in google-chrome chromium chromium-browser chrome; do
    if command -v "$candidate" >/dev/null 2>&1; then
      command -v "$candidate"
      return 0
    fi
  done

  printf 'error: Chrome/Chromium executable not found. Install Chrome/Chromium or pass --chrome.\n' >&2
  return 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -o|--output)
      output_pdf="$(resolve_from_root "$2")"
      shift 2
      ;;
    --ppt-dir)
      ppt_dir="$(resolve_from_root "$2")"
      shift 2
      ;;
    --chrome)
      chrome_bin="$2"
      shift 2
      ;;
    --page-width-in)
      page_width_in="$2"
      shift 2
      ;;
    --page-height-in)
      page_height_in="$2"
      shift 2
      ;;
    --slide-width-px)
      slide_width_px="$2"
      shift 2
      ;;
    --slide-height-px)
      slide_height_px="$2"
      shift 2
      ;;
    --keep-temp)
      keep_temp=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'error: unknown option: %s\n' "$1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "$ppt_dir/scripts/presentation.js" ]]; then
  printf 'error: slide manifest not found: %s\n' "$ppt_dir/scripts/presentation.js" >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  printf 'error: python3 is required to build the temporary print HTML.\n' >&2
  exit 1
fi

chrome="$(find_chrome)"
mkdir -p "$(dirname "$output_pdf")"

temp_dir="$(mktemp -d -t recreation-ppt-pdf-XXXXXX)"
cleanup() {
  if [[ "$keep_temp" -eq 1 ]]; then
    printf 'Kept temporary files: %s\n' "$temp_dir"
  else
    rm -rf "$temp_dir"
  fi
}
trap cleanup EXIT

print_html="$temp_dir/print.html"
slide_count_file="$temp_dir/slide_count"

python3 - "$ppt_dir" "$print_html" "$slide_count_file" "$page_width_in" "$page_height_in" "$slide_width_px" "$slide_height_px" <<'PY'
from __future__ import annotations

import html
import re
import sys
from pathlib import Path


ppt_dir = Path(sys.argv[1]).resolve()
print_html = Path(sys.argv[2])
slide_count_file = Path(sys.argv[3])
page_width_in = float(sys.argv[4])
page_height_in = float(sys.argv[5])
slide_width_px = float(sys.argv[6])
slide_height_px = float(sys.argv[7])

if page_width_in <= 0 or page_height_in <= 0 or slide_width_px <= 0 or slide_height_px <= 0:
    raise SystemExit("error: page and slide dimensions must be positive numbers")

css_px_per_in = 96
page_width_px = page_width_in * css_px_per_in
page_height_px = page_height_in * css_px_per_in
stage_scale = min(page_width_px / slide_width_px, page_height_px / slide_height_px)

manifest = ppt_dir / "scripts" / "presentation.js"
source = manifest.read_text(encoding="utf-8")
matches = re.finditer(
    r"\{\s*src:\s*[\"'](?P<src>[^\"']+)[\"']\s*,\s*title:\s*[\"'](?P<title>[^\"']+)[\"']",
    source,
    re.DOTALL,
)

slides = []
for match in matches:
    src = match.group("src")
    title = match.group("title")
    relative_src = src[2:] if src.startswith("./") else src
    slide_path = (ppt_dir / relative_src).resolve()
    if not slide_path.is_file():
        raise SystemExit(f"error: slide file not found: {slide_path}")
    slides.append((title, slide_path.as_uri()))

if not slides:
    raise SystemExit(f"error: no slides found in {manifest}")

pages = []
for number, (title, file_uri) in enumerate(slides, start=1):
    escaped_title = html.escape(title, quote=True)
    escaped_uri = html.escape(file_uri, quote=True)
    pages.append(
        f'''  <section class="pdf-page" aria-label="{escaped_title}">
    <div class="pdf-stage">
      <iframe class="pdf-frame" title="{number:02d}. {escaped_title}" src="{escaped_uri}"></iframe>
    </div>
  </section>'''
    )

print_html.write_text(
    f'''<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>recreation_ppt PDF export</title>
  <style>
    @page {{
      size: {page_width_in:g}in {page_height_in:g}in;
      margin: 0;
    }}

    * {{
      box-sizing: border-box;
    }}

    html,
    body {{
      margin: 0;
      padding: 0;
      background: #ffffff;
    }}

    body {{
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }}

    .pdf-page {{
      width: {page_width_px:g}px;
      height: {page_height_px:g}px;
      margin: 0;
      padding: 0;
      display: grid;
      place-items: center;
      overflow: hidden;
      background: #ffffff;
      break-after: page;
      page-break-after: always;
    }}

    .pdf-page:last-child {{
      break-after: auto;
      page-break-after: auto;
    }}

    .pdf-stage {{
      width: {slide_width_px:g}px;
      height: {slide_height_px:g}px;
      transform: scale({stage_scale:g});
      transform-origin: center center;
    }}

    .pdf-frame {{
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
      background: #ffffff;
    }}
  </style>
</head>
<body>
{chr(10).join(pages)}
</body>
</html>
''',
    encoding="utf-8",
)
slide_count_file.write_text(str(len(slides)), encoding="utf-8")
PY

"$chrome" \
  --headless=new \
  --window-size="$slide_width_px,$slide_height_px" \
  --disable-gpu \
  --no-sandbox \
  --allow-file-access-from-files \
  --user-data-dir="$temp_dir/chrome-profile" \
  --no-pdf-header-footer \
  --print-to-pdf="$output_pdf" \
  "file://$print_html"

if [[ ! -s "$output_pdf" ]]; then
  printf 'error: PDF was not created: %s\n' "$output_pdf" >&2
  exit 1
fi

printf 'Exported %s slides to %s\n' "$(cat "$slide_count_file")" "$output_pdf"
