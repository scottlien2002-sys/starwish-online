#!/usr/bin/env bash
# A 的怪物記憶體修正：可重現測試（Claude C）。
# 讀 A 的整合分支（唯讀），各建一份「原樣」和「套用修正」的暫存副本，用 ?lab=monstermem 跑同一組檢查：
#   原樣 → 應該重現兩個漏洞；套用修正 → 兩個漏洞消失、剩下的怪物貼圖仍有效。
# 不修改 A 的分支；暫存副本在 /tmp/a-memfix。
# 用法：bash tests/e2e/a-memfix/run.sh [A 的分支，預設 integration/stage88-playable]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
BRANCH="${1:-integration/stage88-playable}"
PATCH="$ROOT/docs/integration/a-memfix/RiggedMonsterVisual.memfix.patch"
OUT="$ROOT/test-results/a-memfix"
mkdir -p "$OUT"
cd "$ROOT"
git fetch -q --depth=1 origin "$BRANCH"
A_SHA="$(git rev-parse FETCH_HEAD)"
echo "A 的分支 $BRANCH @ ${A_SHA::8}" | tee "$OUT/a-sha.txt"
rm -rf /tmp/a-memfix && mkdir -p /tmp/a-memfix
status=0
for v in unpatched patched; do
  W="/tmp/a-memfix/$v"
  mkdir -p "$W"
  git archive HEAD | tar -x -C "$W"
  ln -s "$ROOT/node_modules" "$W/node_modules"
  # A 的怪物載入程式（RiggedMonsterVisual 與它依賴的規格檔）蓋到暫存副本
  git archive "$A_SHA" src/monsters/rigged src/monsters/framework/types.ts | tar -x -C "$W"
  if [ "$v" = patched ]; then (cd "$W" && patch -p1 --no-backup-if-mismatch < "$PATCH"); fi
  (cd "$W" && npx vite build --logLevel warn > "$OUT/build-$v.txt" 2>&1) || { echo "建置失敗：$v"; cat "$OUT/build-$v.txt"; exit 1; }
  expect=$([ "$v" = patched ] && echo clean || echo leak)
  node "$ROOT/tests/e2e/a-memfix/check.mjs" "$W/dist" "$v" "$expect" "$OUT" || status=1
done
exit $status
