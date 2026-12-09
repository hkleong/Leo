#!/bin/bash
# usage: lint.sh path/to/index.html  -> prints no-undef / no-unused-vars findings for the big inline script
L=${WORK:-/tmp/vipwork}/lint; mkdir -p $L; cp "$(dirname "$0")/eslint.config.cjs" $L/
python3 - "$1" "$L" <<'PY'
import re, sys
s = open(sys.argv[1], encoding='utf-8').read()
blocks = re.findall(r'<script>(.*?)</script>', s, re.S)
big = max(blocks, key=len)
start = s[:s.index(big)].count('\n')
open(sys.argv[2] + '/main.js', 'w').write('\n' * start + big)
PY
cd $L && NODE_PATH=/opt/node-tools/node_modules /opt/node-tools/node_modules/.bin/eslint --no-config-lookup -c $L/eslint.config.cjs main.js 2>&1 | grep -E "no-undef|no-unused-vars|Parsing error" | sed 's/  */ /g'
