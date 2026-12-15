#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

npx vite build --config vite.pages.config.ts
touch dist-pages/.nojekyll
# Embed the actual deployment revision, not a hard-coded label.
node --input-type=module -e 'import fs from "node:fs"; const p="dist-pages/index.html"; const sha=process.env.GITHUB_SHA||"local"; if (!/^(?:[a-f0-9]{40}|local)$/.test(sha)) throw Error("invalid build revision"); fs.writeFileSync(p,fs.readFileSync(p,"utf8").replace("</head>", `<meta name="ssw-build" content="${sha}"></head>`));'

test -f dist-pages/index.html
test -f dist-pages/.nojekyll
test -n "$(find dist-pages/assets -maxdepth 1 -type f -name '*.js' -print -quit)"
test -n "$(find dist-pages/assets -maxdepth 1 -type f -name '*.css' -print -quit)"
