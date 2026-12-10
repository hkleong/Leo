#!/usr/bin/env bash
# 把小镇冒险发布到 GitHub Pages（https://hkleong.github.io/Leo/）。
# Pages 从分支 claude/nice-mayer-kj72ni 的 docs/ 目录发布；这里只替换 docs/ 根目录下的
# index.html、game.js、sw.js、manifest.webmanifest 和 assets/，其它子目录原样保留。
# 不检出那个分支（它有几百 MB），直接用 git 底层命令在临时索引里改好再推送。
# 用法：在仓库任意位置运行  bash game/tools/deploy_pages.sh
set -euo pipefail
PAGES_BRANCH=claude/nice-mayer-kj72ni
ROOT=$(git rev-parse --show-toplevel)
GAME="$ROOT/game"
cd "$ROOT"

git fetch -q origin "$PAGES_BRANCH"
BASE=$(git rev-parse FETCH_HEAD)
export GIT_INDEX_FILE=$(mktemp)
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git read-tree "$BASE"

add() { # add <本地文件> <docs 下的路径>
  local sha; sha=$(git hash-object -w "$1")
  git update-index --add --cacheinfo 100644,"$sha","docs/$2"
}
# 第一次部署时把原来的首页（霓虹湾）留作 neon.html
if ! git cat-file -e "$BASE:docs/neon.html" 2>/dev/null && git cat-file -e "$BASE:docs/index.html" 2>/dev/null; then
  git update-index --add --cacheinfo 100644,"$(git rev-parse "$BASE:docs/index.html")",docs/neon.html
fi
# 先删掉旧的 assets/，再放入当前版本
git ls-files -z -- docs/assets | xargs -0 -r git update-index --force-remove
for f in index.html game.js sw.js manifest.webmanifest; do add "$GAME/$f" "$f"; done
for f in "$GAME"/assets/*; do add "$f" "assets/$(basename "$f")"; done
grep -q . <(git ls-files docs/.nojekyll) || add /dev/null .nojekyll

TREE=$(git write-tree)
if [ "$TREE" = "$(git rev-parse "$BASE^{tree}")" ]; then echo "没有变化，不用部署"; exit 0; fi
SRC=$(git -C "$ROOT" rev-parse --short HEAD)
COMMIT=$(git commit-tree "$TREE" -p "$BASE" -m "部署小镇冒险到 GitHub Pages（来自 $SRC）" \
  -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_011oS1hFF2LjPkaSuqg5tmN4")
git push -q origin "$COMMIT:refs/heads/$PAGES_BRANCH"
echo "已推送 $COMMIT -> $PAGES_BRANCH，约 1 分钟后生效：https://hkleong.github.io/Leo/"
