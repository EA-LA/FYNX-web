#!/usr/bin/env bash
set -euo pipefail
git add -- i18n/segments i18n/status.json
if git diff --cached --quiet; then exit 0; fi
git config user.name 'FYNX translation publisher'
git config user.email 'actions@users.noreply.github.com'
git commit -qm "Refresh validated translations and backlog"
# A normal fast-forward push is a compare-and-swap on our source revision.
# Accept unrelated changes only if our inputs (including the generator) still match.
git fetch -q origin main
if ! git diff --quiet HEAD^ origin/main -- '*.html' 'intelligence/data' 'scripts' 'i18n' 'assets' 'sitemap.xml'; then
  echo "::warning::Source changed during translation. Recovery will rebuild from current main."
  exit 1
fi
checkpoint=$(git rev-parse HEAD)
git switch --discard-changes --detach origin/main
git cherry-pick "$checkpoint"
git push origin HEAD:main
