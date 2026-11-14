#!/usr/bin/env bash
set -euo pipefail
API_URL="${API_URL:-http://127.0.0.1:3333/health}"
DOC_URL="${DOC_URL:-http://127.0.0.1:3334/health}"
WEB_URL="${WEB_URL:-http://127.0.0.1:5173/}"
fail=0
check(){ local name="$1" url="$2"; if curl -fsS --max-time 5 "$url" >/dev/null; then echo "OK $name $url"; else echo "FAIL $name $url"; fail=1; fi }
check clinical-api "$API_URL"
check document-service "$DOC_URL"
check web "$WEB_URL"
exit $fail
