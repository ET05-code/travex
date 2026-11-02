#!/usr/bin/env bash
# Lists every "@/..." import that does not resolve to a file in this project.
missing=0
while IFS=: read -r file spec; do
  p="${spec#@/}"
  for c in "$p.ts" "$p.tsx" "$p/index.ts" "$p/index.tsx"; do [ -f "$c" ] && continue 2; done
  echo "MISSING  $p.ts(x)   <- imported by $file"; missing=1
done < <(grep -rhoE --include='*.ts' --include='*.tsx' --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=generated \
  "from ['\"]@/[^'\"]+['\"]" . -H 2>/dev/null | sed -E "s#^\./([^:]+):from ['\"](@/[^'\"]+)['\"]#\1:\2#")
[ $missing -eq 0 ] && echo "all @/ imports resolve"
