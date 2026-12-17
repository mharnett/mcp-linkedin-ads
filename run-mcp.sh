#!/bin/bash
# Wrapper to launch LinkedIn Ads MCP with tokens from Keychain
#
# Shared Keychain helper (drak-ops): resolves through the installed package
# location, not a vendored copy — see drak_ops.keychain.keychain_shell_helper_path().
# The first python3 on PATH may lack drak_ops: a project venv (VS Code's Python
# activation) puts its own first, and the helper path came back empty. Try each
# candidate until one imports drak_ops; DRAK_OPS_PYTHONS replaces the list (tests).
DRAK_OPS_PYTHONS="${DRAK_OPS_PYTHONS:-python3 /usr/local/bin/python3 /opt/homebrew/bin/python3}"
HELPER=""
for PY in $DRAK_OPS_PYTHONS; do
  HELPER="$("$PY" -c 'from drak_ops.keychain import keychain_shell_helper_path as p; print(p())' 2>/dev/null || true)"
  [ -n "$HELPER" ] && [ -r "$HELPER" ] && break
  HELPER=""
done
if [ -z "$HELPER" ]; then
  echo "[FATAL] drak_ops helper import failed (tried: $DRAK_OPS_PYTHONS)." >&2
  echo "  A project venv may be active: run 'deactivate' before starting Claude, then /mcp reconnect." >&2
  exit 1
fi
source "$HELPER"

export LINKEDIN_ADS_CLIENT_ID=$(keychain_get "linkedin-client-id" 2>/dev/null)
export LINKEDIN_ADS_CLIENT_SECRET=$(keychain_get "linkedin-client-secret" 2>/dev/null)
# Tokens: one set of items, account linkedin-api, shared with oauth_flow.py and
# get-refresh-token.cjs, which write them, and with this server's own refresh,
# which updates them. The linkedin-ads-mcp items written before 1.3 are read
# only when the canonical one is missing.
# The expiry describes the canonical access token, so it is exported only with
# that token; without it the server uses the token until LinkedIn answers 401.
export LINKEDIN_ADS_ACCESS_TOKEN=$(keychain_get "linkedin-access-token" "linkedin-api" 2>/dev/null)
if [ -n "$LINKEDIN_ADS_ACCESS_TOKEN" ]; then
  export LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT=$(keychain_get "linkedin-token-expires-at" "linkedin-api" 2>/dev/null)
else
  export LINKEDIN_ADS_ACCESS_TOKEN=$(keychain_get "linkedin-access-token" "linkedin-ads-mcp" 2>/dev/null)
  unset LINKEDIN_ADS_ACCESS_TOKEN_EXPIRES_AT
fi
export LINKEDIN_ADS_REFRESH_TOKEN=$(keychain_get "linkedin-refresh-token" "linkedin-api" 2>/dev/null \
  || keychain_get "LINKEDIN_ADS_REFRESH_TOKEN" "linkedin-ads-mcp" 2>/dev/null)

# Fail fast if critical credentials are missing
if [ -z "$LINKEDIN_ADS_CLIENT_ID" ]; then
  echo "[FATAL] LINKEDIN_ADS_CLIENT_ID is empty -- Keychain lookup failed." >&2
  echo "  Fix: security add-generic-password -s linkedin-client-id -w 'YOUR_CLIENT_ID'" >&2
  exit 1
fi

if [ -z "$LINKEDIN_ADS_ACCESS_TOKEN" ] && [ -z "$LINKEDIN_ADS_REFRESH_TOKEN" ]; then
  echo "[FATAL] Neither ACCESS_TOKEN nor REFRESH_TOKEN found -- at least one is required." >&2
  echo "  Fix: node get-refresh-token.cjs  (log in as the account that owns the app)" >&2
  exit 1
fi

exec node /Users/mark/claude-code/mcps/mcp-linkedin-ads/dist/index.js
