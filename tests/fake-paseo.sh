#!/bin/sh
# Fake paseo CLI for the runtime tests, with synthetic data only. The response delay
# (seconds) and the number of providers are read from files in $PASEO_FAKE_DIR.
if [ "$1" = "--version" ]; then
  echo "0.0.0-fake"
  exit 0
fi
if [ "$1 $2" = "daemon start" ]; then
  printf '%s\n' "$4" >>"$PASEO_FAKE_DIR/starts"
  [ "$PASEO_FAKE_SCOPED" = 1 ] || exit 1
  case "$5" in
    --delayed) sleep 1 ;;
    --slow) echo running >"$PASEO_FAKE_DIR/daemon"; exec sleep 15 ;;
    --fail) echo "private command output" >&2; exit 1 ;;
    --wait) exec sleep 15 ;;
    --noop) exit 0 ;;
  esac
  echo running >"$PASEO_FAKE_DIR/daemon"
  exit 0
fi
if [ -f "$PASEO_FAKE_DIR/daemon" ]; then
  printf '%s\n' "$*" >>"$PASEO_FAKE_DIR/usage"
  code=$(cat "$PASEO_FAKE_DIR/daemon")
  if [ "$code" != "running" ]; then
    printf '{"error":{"code":"%s","message":"Fake daemon error"}}\n' "$code" >&2
    exit 1
  fi
fi
sleep "$(cat "$PASEO_FAKE_DIR/delay")"
n=$(cat "$PASEO_FAKE_DIR/providers")
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf '['
i=1
while [ "$i" -le "$n" ]; do
  [ "$i" -gt 1 ] && printf ','
  printf '{"id":"p%d","sourceId":"fake","sourceLabel":"Provider %d","icon":null,"account":{"label":"test"},' "$i" "$i"
  printf '"fetchedAt":"%s","successfulAt":"%s","report":{"status":"available","planLabel":"Plan","windows":[' "$now" "$now"
  printf '{"id":"session","label":"Session","shortLabel":"5h","summary":true,"usedPct":%d,"tone":"ok"},' $((i * 7 % 100))
  printf '{"id":"week","label":"Weekly","shortLabel":"7d","summary":true,"usedPct":%d,"tone":"ok"}],' $((i * 13 % 100))
  printf '"balances":[],"details":[]}}'
  i=$((i + 1))
done
printf ']\n'
