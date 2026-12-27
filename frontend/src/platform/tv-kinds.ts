import {
  type Engine,
  provenTvKinds,
  proveTvKind,
  type TestedTvKind,
} from '@filmes/engine'
import { appEngine } from './engine'
import { valueOrCode } from './engine-log'

// The kinds of TV out of "em teste" (#4028, spec #4020). Server only.

/** A player's word that a title played whole on its kind of TV; undefined
 * when `body` is another report. */
export const proofOf = (engine: Pick<Engine, 'run'>, body: unknown) =>
  typeof body === 'object' && body !== null && 'finished' in body
    ? engine.run(proveTvKind(body.finished))
    : undefined

/** What the guide reads: none when the engine cannot say, and every kind is
 * then "em teste". */
export const appProvenTvKinds = async (): Promise<TestedTvKind[]> =>
  valueOrCode('proven TV kinds', await appEngine().run(provenTvKinds)) ?? []
