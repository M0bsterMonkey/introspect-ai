#!/usr/bin/env bash
# Bundles the agent engine into the "Schedule It" skill, then:
#   1) installs it for Claude Code (all projects):  ~/.claude/skills/schedule-it
#   2) zips it for the Claude app (Settings → Capabilities → Skills → Upload): ../output/schedule-it.zip
set -euo pipefail
cd "$(dirname "$0")/.."
SK=skill/schedule-it
rm -rf "$SK/engine"
mkdir -p "$SK/engine/lib/helpers" "$SK/engine/js"
cp cli.mjs "$SK/engine/"
cp lib/*.js "$SK/engine/lib/"
cp lib/helpers/*.js "$SK/engine/lib/helpers/"
cp js/samples.js "$SK/engine/js/"
printf '{ "type": "module", "private": true }\n' > "$SK/engine/package.json"

DEST="$HOME/.claude/skills/schedule-it"
rm -rf "$DEST"; mkdir -p "$DEST"; cp -r "$SK"/. "$DEST"/
echo "Installed for Claude Code -> $DEST"

OUT="../output"; mkdir -p "$OUT"; rm -f "$OUT/schedule-it.zip"
if command -v zip >/dev/null; then (cd skill && zip -qr "../$OUT/schedule-it.zip" schedule-it)
else powershell.exe -NoProfile -Command "Compress-Archive -Path 'skill/schedule-it' -DestinationPath '$OUT/schedule-it.zip' -Force"; fi
echo "Zipped for the Claude app -> output/schedule-it.zip"
