// Tag pedida [tag] (#587): "tipo enemies to lovers", "com a tag heist". The
// tags of `tags` pull the order (`signals/tag.ts`) and remove no film; this
// file only keeps them in the Session version's `context.constraints`, so a
// refazer asks for them again (`sessionRedoRequest`) and the Cartaz's top
// says them. Every film passes.

import { Effect } from 'effect'
import { pass, type Constraint, type ConstraintModule } from '../constraints.ts'

export interface TagRequest {
  /** Tags or subgenres of the tag vocabulary (`searchTags`), by English
   * name or pt-BR label: each pulls the film it backs. */
  readonly tags?: ReadonlyArray<string>
}

const labelOf = (names: ReadonlyArray<string>): string =>
  `${names.length === 1 ? 'tag' : 'tags'} ${names.join(', ')}`

const tag = (names: ReadonlyArray<string>): Constraint => ({
  name: 'tag',
  toJson: () => ({ tags: [...names] }),
  stored: () => ({ name: 'tag', tags: [...names] }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
})

export const tagModule: ConstraintModule<TagRequest> = {
  name: 'tag',
  read: (request) =>
    Effect.succeed(
      request.tags && request.tags.length > 0
        ? tag([...new Set(request.tags)])
        : undefined,
    ),
  label: (stored) =>
    labelOf(Array.isArray(stored['tags']) ? stored['tags'].map(String) : []),
}

/** How the Leitura do pedido labels the tags it read. */
export const tagLabel = labelOf
