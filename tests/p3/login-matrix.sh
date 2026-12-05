#!/usr/bin/env bash
# Stage 8.8-P3（A）：登入等待／登入資料保護的情境矩陣（本機；D 的 sleepy.mjs＋coldstart.mjs；不是 iPhone）
# 前提：dist 已放在 http://127.0.0.1:18900/preview-x/、遊戲伺服器在 18901。結果寫到 $OUT/login-*.json，全部符合預期才結束碼 0。
set -u
OUT=${OUT:-test-results/p3-login}
mkdir -p "$OUT"
D=tests/diag/stage88-stability
fail=0
LAST_TOK=""
reg() { curl -s -X POST -H 'content-type: application/json' -d "{\"username\":\"$1\",\"password\":\"p3pass1234\"}" http://127.0.0.1:18901/auth/register | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).token??"")}catch{}})'; }
run() { # 名稱 MODE WAKE_MS ACCOUNT(token|guest|bogus) 預期（regex）
  local name=$1 mode=$2 wake=$3 who=$4 expect=$5 tok=""
  case $who in account) tok=$(reg "p3u${RANDOM}${RANDOM}");; reuse) tok=$LAST_TOK;; bogus) tok="bogus-token-p3";; esac
  LAST_TOK=$tok
  if [ "$mode" = "awake" ]; then PXMODE=hold; wake=1; else PXMODE=$mode; fi
  PORT=18902 TARGET=18901 MODE=$PXMODE WAKE_MS=$wake node $D/sleepy.mjs > "$OUT/login-$name.proxy.log" 2>&1 &
  local px=$!
  sleep 1
  TOKEN="$tok" PREVIEW=preview-x node $D/coldstart.mjs > "$OUT/login-$name.json" 2>"$OUT/login-$name.err"
  kill $px 2>/dev/null; wait $px 2>/dev/null
  local out; out=$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(String(j.out).replace(/\s*\n\s*/g," ")+" | "+j.totalS+" s")' "$OUT/login-$name.json" 2>/dev/null || echo "NO-RESULT")
  if echo "$out" | grep -Eq "$expect"; then echo "PASS $name：$out"; else echo "FAIL $name：$out（預期 /$expect/）"; fail=1; fi
}
# 已登入玩家：主機醒著／卡住 40 秒／喚醒前回 502（20 秒醒）→ 帳號角色、憑證保留
run awake-account        awake 1      account "online acct=account-char token=kept"
run hold40-account       hold  40000  account "online acct=account-char token=kept"
run fail502-account      fail  20000  account "online acct=account-char token=kept"
# 已登入玩家：超過 90 秒沒有回應 → 顯示錯誤、憑證保留（不可默默變成訪客）
run timeout100-account   hold  100000 account "FAIL .*token=kept|token=kept.*(沒有回應|稍後)"
# 逾時後重新登入（主機已醒）→ 帳號角色
run relogin-account      awake 1      reuse   "online acct=account-char token=kept"
# 訪客：502 喚醒 → 訪客上線
run fail502-guest        fail  20000  guest   "online acct=guest"
# 伺服器明確回 401（憑證無效）→ 才刪憑證
run bogus-token          awake 1      bogus   "token=gone"
exit $fail
