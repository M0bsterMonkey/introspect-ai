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

OUT="../output"; mkdir -p "$OUT"
# SKILL.md must sit at the TOP of the zip (no wrapper folder), with forward-slash paths.
python - "$SK" "$OUT/schedule-it.zip" <<'PY'
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for f in files:
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, src).replace(os.sep, '/'))
PY
echo "Zipped for the Claude app -> output/schedule-it.zip"
