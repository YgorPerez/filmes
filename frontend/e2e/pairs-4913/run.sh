cd /c/projects/ygor/filmes-lanes/lane-10/frontend
one=corrected,focus,corrected,direct,corrected,direct,focus
for b in $BLOCKS; do
  node "$OUT/calm.mjs"
  echo "block $b starts $(date +%T)"
  rm -f "$OUT/block-$b.jsonl"
  E2E_BUILT=1 E2E_SPECS="pairs-a.e2e.ts pairs-d.e2e.ts" PAIRS_FROM=$((b % 4)) PAIRS_OUT="$OUT/block-$b.jsonl" PAIRS_PLAN=$one,$one PAIRS_MS=1500000 pnpm exec playwright test --project mobile --workers=2 > "$OUT/block-$b.log" 2>&1
  echo "block $b exit $? $(wc -l < "$OUT/block-$b.jsonl") launches at $(date +%T)"
done
