// The words a Wikidata genre goes by on a screen (#1034). Its Catálogo
// label is the Portuguese one when Wikidata has it, else the English one
// ("crime drama film", "vigilante film"). When the Tag Genome has the same
// genre, `config/tag_labels.toml` (#560) already says it in Portuguese
// ("vigilante" is "justiceiro"): the line takes that. The entity keeps its
// label, so the tag vocabulary still joins the genre and the genome tag by
// name.

import { Effect } from 'effect'
import type { Environment } from '../runtime/Environment.ts'
import { searchKey } from './search-key.ts'
import { tagLabels } from './tag-labels.ts'

/** What English genre labels end with and the genome's tags do not. */
const SUFFIX = / (?:film|movie)$/u

/** The label → its screen words, for the genres of `tag_labels.toml`; any
 * other label stays as it is. A file `pnpm tag-labels` would refuse leaves
 * every label as it is: a line's words never stop a Recomendação. */
export const genreLabels: Effect.Effect<
  (label: string) => string,
  never,
  Environment
> = tagLabels.pipe(
  Effect.orElseSucceed(() => ({ labels: new Map<string, string>() })),
  Effect.map(({ labels }) => {
    const byKey = new Map(
      [...labels].map(([tag, label]) => [searchKey(tag), label] as const),
    )
    return (label: string) => {
      const key = searchKey(label)
      return byKey.get(key) ?? byKey.get(key.replace(SUFFIX, '')) ?? label
    }
  }),
)
