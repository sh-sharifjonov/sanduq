#!/usr/bin/env bash
# Checks that the site serves exactly the release build: every file of the SHA-256 manifest from the GitHub Release
# is downloaded and hashed (risk "code delivery", ADR 0007; SECURITY.md). Any change, injected script included, fails.
#   web/scripts/verify-deploy.sh sanduq-web-v1.4.0.sha256 [https://sanduq.pages.dev]
set -euo pipefail
manifest=$1
base=${2:-https://sanduq.pages.dev}
sha() { if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi | cut -d' ' -f1; }
bad=0
while read -r want path; do
  path=${path#\*}; path=${path#./}   # "*" = binary-mode marker of sha256sum on Windows
  [ "$path" = _headers ] && continue   # consumed by Cloudflare, not served; its effect is the response headers
  got=$(curl -fsSL "$base/$path" | sha) || got=missing   # -L: Pages redirects x.html to x, index.html to /
  if [ "$got" != "$want" ]; then echo "MISMATCH $path"; bad=1; fi
done < "$manifest"
[ "$bad" = 0 ] && echo "OK: $base serves the build from $manifest"
exit "$bad"
