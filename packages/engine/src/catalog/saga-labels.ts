// `config/saga_labels.toml` (#1559): the Brazilian name of a Saga whose
// Wikidata item has no `pt` or `pt-br` label, by its QID ("The Infinity
// Saga" is "Saga do Infinito"). Wikidata gives most sagas a Portuguese
// label, and the Catálogo has no TMDB collection names, so the few known
// sagas left in English are named here by hand.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const SagaLabelsToml = Schema.Record(Schema.String, Schema.String)

/** The pt-BR name by saga QID; empty without the file. A key that is no
 * QID, or an empty name, is `invalid_config`. */
export const sagaLabels: Effect.Effect<
  ReadonlyMap<string, string>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const env = yield* Environment
  const file = join(env.config, 'saga_labels.toml')
  const labels = new Map<string, string>()
  if (!existsSync(file)) return labels
  for (const [id, label] of Object.entries(
    yield* env.readConfig('saga_labels', SagaLabelsToml),
  )) {
    if (!/^Q\d+$/.test(id) || label.trim() === '')
      return yield* engineError(
        'invalid_config',
        `${file}: ${JSON.stringify(id)}: a chave é o QID da saga e o valor, o nome`,
      )
    labels.set(id, label.trim())
  }
  return labels
})
