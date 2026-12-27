# A reason about her taste weighs what its own numbers were measured to be worth

A reason's weight in the order was one of three levels, its Força (1, 0.6 or 0.3), set by hand. Spec #3809 asked for weights that were measured, and only if the order got better (#3828).

## Decision

- **A measured Evidência carries its whole weight in `base`, with `measured: true`.** `contribution` returns it as it is, and the Força only labels the line. The formulas are in `packages/engine/src/evidence/measured.ts` and their numbers in `[measured]` of `config/weights.toml`: a Nota's worth by its percentile, the group of high Notas on an elo, the MovieLens neighbourhood by its lift, and the taste neighbours by how many they are and how much they agree.
- **What no one measured keeps a hand-set weight times the Força's multiplier:** a Declarado, a Relato, a pairwise answer, a watchlist, the Climas and the other film lines, and everything from the TMDB. MovieLens says nothing about the first ones, and the spec fits nothing on TMDB data, so the fit takes its collections and recommendations out of the engine.
- **`[path.weight]` still multiplies the series and the cast**, so what a Pessoa sets in Como o app escolhe works as before. `[measured.series]` and `[measured.cast]` are parts of it.
- **A Nota up to percentile 0.4 weighs nothing.** The fit was free to let a low Nota count against a film, and it gave 0. Such an Evidência stays as a Fact, so the film keeps its band in the order, and it does not show: a line that weighs nothing is neither for nor against.
- **No reason weighs more than 1**, what "amo o Villeneuve" weighs, so a measured reason cannot drown what she says.

## How the weights were made

On MovieLens ml-32m, with the database of 2026-12-26. The rule was on #3828 before any run, and the weights were there before any check user was scored.

1. The engine writes every reason of 600 users (seed 32) with its numbers, and the utility is rebuilt outside it. Rebuilt with the old weights, it gives the engine's own order.
2. The fit moves one weight at a time and keeps a step only when the mean Lugar of those users rises by more than one standard error, until none does.
3. The frozen weights are checked once on 1,000 users of seed 30 and 1,000 of seed 31, none of them in the fit: Lugar +1.52 ± 0.37 and +1.04 ± 0.32, with no deciding measure worse.

The scripts and the engine's side of them are on the branch `lab/3828-measured-weights` (commit cfb1954d2), which is not for merging.

## When to fit again

- A signal of taste enters or leaves, or the way one of them finds its films changes.
- The pinned ml-32m changes, or `[utility]`, `[rating_decay]` or `[rating_percentile]` does: the weights were fitted with those.
- Never by hand, one number at a time: they were fitted together.

A new fit needs new check seeds. Seeds 27 to 32 are spent.

## Consequences

- **The top of the list is more alike from one person to the next.** Over the check users, the top 5 of all of them holds 185 and 195 different films, against 263 and 287, and The Shawshank Redemption is in 63% and 64% of them, against 33% and 32%. The rule did not measure this. Against films as well known as the one she liked, the order still got better (+1.35 ± 0.47 and +1.39 ± 0.43 of the pairs).
- MovieLens users mostly rate films they expect to like, so the fit cannot see a film avoided for a bad reason. That is one way to read the 0 of a low Nota.
- The `strength.multiplier` rows of the `evaluate` grid now move only the hand-set reasons.
