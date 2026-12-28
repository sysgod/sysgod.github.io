#!/usr/bin/env bash
# Server-side no-downgrade guard for the team pages (owner 2026-12-18: "запретить нужно выкладывать старые страницы аналитики";
# recurred at 12:51 UTC the same day: a PC whose studio tree predated the publisher guard published 936a5abb again and wrote the
# old analytics page + dashboard back). The client guard (publisher.js putTpl) only protects PCs that already synced it, so the
# Pages repo itself now holds the canonical copy of every team-page template file under .github/team_tpl/<path>; this script
# (run by .github/workflows/team-pages-guard.yml on every push) copies each canonical file back over a live file that differs.
# The current publisher writes the canonical copy in the same commit as the page; an old publisher never touches .github/, so
# its overwrite is undone within a minute. Source of truth: Tools/PrototypeForge/teamsite/pages_guard/ (gate pages_guard_selftest.js).
# A hand edit of a team page must update .github/team_tpl too, or it is reverted.
set -euo pipefail
cd "${1:-.}"
[ -d .github/team_tpl ] || { echo "0 restored (no .github/team_tpl)"; exit 0; }
n=0
while IFS= read -r -d '' c; do
  rel="${c#.github/team_tpl/}"
  if ! cmp -s "$c" "$rel"; then mkdir -p "$(dirname "$rel")"; cp "$c" "$rel"; echo "restored $rel"; n=$((n+1)); fi
done < <(find .github/team_tpl -type f -print0)
echo "$n restored"
