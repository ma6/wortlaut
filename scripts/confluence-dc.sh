#!/usr/bin/env bash
# Confluence Data Center in Docker for testing sending (#77).
#
#   scripts/confluence-dc.sh up      start (colima VM "wortlaut", 4 CPUs, 6 GB)
#   scripts/confluence-dc.sh status  is Confluence up?
#   scripts/confluence-dc.sh down    stop, keep the data
#   scripts/confluence-dc.sh reset   stop and delete the data
#
# Licence: Atlassian's public 3-hour timebomb licence for Confluence Data
# Center, fetched at start (it is not kept in the repo). Or set
# ATL_LICENSE_KEY yourself.
set -euo pipefail

cd "$(dirname "$0")/confluence-dc"
PROFILE=wortlaut
CONTEXT=colima-$PROFILE
LICENSE_PAGE=https://developer.atlassian.com/platform/marketplace/timebomb-licenses-for-testing-server-apps/
compose() { docker --context "$CONTEXT" compose "$@"; }

licence() {
  curl -fsSL "$LICENSE_PAGE" | python3 -c '
import re, sys
page = sys.stdin.read()
m = re.search(r"Confluence Data Center license, expires in 3 hours.*?``` ?[a-z]*\\n(.*?)\\n```", page, re.S)
if not m:
    sys.exit("No Confluence Data Center licence found on the timebomb page.")
print(m.group(1).replace("\\n", "\n").strip())
'
}

# The setup wizard on the first start: one node, an empty site, users in
# Confluence, admin "admin" / "wortlaut" (only reachable on 127.0.0.1),
# then a space "UX Research" (UXR) with a page "Interviews".
setup() {
  local base=http://localhost:8090 jar page token
  jar="$(mktemp)"
  page="$(mktemp)"
  trap 'rm -f "$jar" "$page"' RETURN
  # Each step: the page before gives the form's atl_token.
  post() {
    token="$(grep -o 'name="atl_token" value="[^"]*"' "$page" | head -1 | sed 's/.*value="//;s/"$//')"
    curl -fsSL -b "$jar" -c "$jar" -o "$page" -X POST "$base/setup/$1" --data-urlencode "atl_token=$token" "${@:2}"
  }
  curl -fsSL -b "$jar" -c "$jar" -o "$page" "$base/bootstrap/selectsetupstep.action"
  post setupcluster.action -d newCluster=skipCluster
  post setupdata.action -d contentChoice=blank --data-urlencode "dbchoiceSelect=Empty Site"
  post setupusermanagementchoice.action -d userManagementChoice=internal \
    --data-urlencode "internal=Manage users and groups within Confluence"
  post setupadministrator.action -d username=admin -d fullName=Admin -d email=admin@example.com \
    -d password=wortlaut -d confirm=wortlaut -d setup-next-button=Next
  grep -q "Setup Successful" "$page" || { echo "Setup did not finish; open $base and finish it there." >&2; return 1; }
  local api=(curl -fsS -u admin:wortlaut -H "Content-Type: application/json" -o /dev/null -X POST)
  "${api[@]}" "$base/rest/api/space" -d '{"key":"UXR","name":"UX Research"}'
  "${api[@]}" "$base/rest/api/content" \
    -d '{"type":"page","title":"Interviews","space":{"key":"UXR"},"body":{"storage":{"value":"<p>Transkripte</p>","representation":"storage"}}}'
  echo "Set up: admin / wortlaut, space UXR with the page Interviews."
}

case "${1:-}" in
  up)
    command -v colima >/dev/null || { echo "colima is missing: brew install colima docker docker-compose" >&2; exit 1; }
    if ! colima status --profile "$PROFILE" >/dev/null 2>&1; then
      colima start --profile "$PROFILE" --cpu 4 --memory 6 --disk 30
    fi
    if [[ -z "${ATL_LICENSE_KEY:-}" ]]; then
      ATL_LICENSE_KEY="$(licence)"
      export ATL_LICENSE_KEY
    fi
    compose up -d
    echo "Waiting for Confluence (the first start takes a few minutes) …"
    for _ in $(seq 1 120); do
      state="$(curl -s http://localhost:8090/status || true)"
      case "$state" in
        *RUNNING*|*FIRST_RUN*) break ;;
      esac
      sleep 5
    done
    echo "Status: ${state:-not reachable}"
    if [[ "$state" == *FIRST_RUN* ]]; then
      setup
    fi
    echo
    echo "http://localhost:8090   Confluence (http, allowed for localhost)"
    echo "https://localhost:8443  the same with a certificate this computer does not trust"
    echo
    echo "Sign in as admin / wortlaut, then create a token on"
    echo "http://localhost:8090/plugins/personalaccesstokens/usertokens.action"
    echo "(avatar › Settings › Personal Access Tokens) and add the connection in"
    echo "Wortlaut with http://localhost:8090."
    ;;
  status)
    curl -s http://localhost:8090/status || echo "not reachable"
    echo
    ;;
  down)
    compose down
    colima stop --profile "$PROFILE"
    ;;
  reset)
    compose down -v
    colima stop --profile "$PROFILE"
    ;;
  *)
    sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
