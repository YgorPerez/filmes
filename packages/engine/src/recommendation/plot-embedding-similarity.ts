import { Effect } from 'effect'
import { hasGenomeSql } from './data-guards.ts'
import { num, text } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'

interface Vector {
  /** Shared by all vectors of this model. */
  readonly squaredScales: Float64Array
  readonly values: Int8Array
  readonly norm: number
  readonly hasGenome: boolean
}

/** Each model's scales, squared, by model name. */
const readModels = (db: Connection) =>
  Effect.gen(function* () {
    const models = new Map<string, Float64Array>()
    for (const row of yield* db.all(
      'SELECT modelo, dimensoes, escalas FROM modelos_de_vetor',
    )) {
      const scales = row['escalas']
      const dims = num(row, 'dimensoes')
      if (!(scales instanceof Uint8Array) || scales.byteLength !== dims * 4)
        continue
      const bytes = new DataView(
        scales.buffer,
        scales.byteOffset,
        scales.byteLength,
      )
      models.set(
        text(row, 'modelo'),
        Float64Array.from(
          { length: dims },
          (_, i) => bytes.getFloat32(i * 4, true) ** 2,
        ),
      )
    }
    return models
  })

/** One stored vector with its norm, or undefined when it does not fit its
 * model or has no length. */
const toVector = (
  bytes: unknown,
  squaredScales: Float64Array | undefined,
  hasGenome: boolean,
): Vector | undefined => {
  if (
    !(bytes instanceof Uint8Array) ||
    squaredScales?.length !== bytes.byteLength
  )
    return undefined
  const values = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let squaredNorm = 0
  for (let i = 0; i < values.length; i++)
    squaredNorm += values[i]! ** 2 * squaredScales[i]!
  if (!(squaredNorm > 0 && Number.isFinite(squaredNorm))) return undefined
  return { squaredScales, values, norm: Math.sqrt(squaredNorm), hasGenome }
}

const readVectors = (db: Connection, ids?: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const vectors = new Map<string, Vector>()
    const models = yield* readModels(db)
    if (models.size === 0) return vectors

    const limit = ids
      ? 'WHERE e.filme_id IN (SELECT value FROM json_each(?))'
      : ''
    for (const row of yield* db.all(
      `SELECT e.filme_id, e.modelo, e.vetor,
              ${hasGenomeSql('e.filme_id')} AS has_genome
         FROM vetores_do_enredo e ${limit}
        ORDER BY e.filme_id`,
      ...(ids ? [JSON.stringify(ids)] : []),
    )) {
      const vector = toVector(
        row['vetor'],
        models.get(text(row, 'modelo')),
        num(row, 'has_genome') === 1,
      )
      if (vector) vectors.set(text(row, 'filme_id'), vector)
    }
    return vectors
  })

const EMPTY = [] as const

function* cosines(
  referenceId: string,
  reference: Vector,
  vectors: ReadonlyMap<string, Vector>,
  among: ReadonlySet<string> | undefined,
) {
  // In the cosine, the two dequantization factors give scale² per dimension.
  // The common 1/127 factor cancels against the norms. Fold the reference,
  // scales and its norm together once, keeping the other vectors as int8.
  const query = Float64Array.from(
    reference.values,
    (value, i) => (value * reference.squaredScales[i]!) / reference.norm,
  )
  for (const [id, film] of vectors) {
    if (
      id === referenceId ||
      film.squaredScales !== reference.squaredScales ||
      (among && !among.has(id))
    )
      continue
    const { values } = film
    let dot = 0
    for (let i = 0; i < query.length; i++) dot += query[i]! * values[i]!
    yield {
      id,
      cosine: Math.max(0, Math.min(1, dot / film.norm)),
      bothHaveGenome: reference.hasGenome && film.hasGenome,
    }
  }
}

/** Broad reads share the catalog file's vectors and norms. The small lists
 * in `evaluate` use a TEMP connection without that memo, so read by id. */
export const plotEmbeddingCosines = (
  db: Connection,
  referenceId: string,
  among: ReadonlySet<string> | undefined,
) =>
  Effect.gen(function* () {
    const vectors =
      among && among.size <= 50
        ? yield* readVectors(db, [referenceId, ...among])
        : yield* db.memo('plot-embedding-vectors', readVectors(db))
    const reference = vectors.get(referenceId)
    return reference ? cosines(referenceId, reference, vectors, among) : EMPTY
  })
