import type { FilmPageViewer } from '@filmes/engine'
import { REWATCH_STATEMENT } from '#/content/film-action'

/** The Declarado she wrote of the film herself, the latest; the
 * Reveria's line is not one she wrote. */
export const declaredOf = (viewer: FilmPageViewer) =>
  viewer.statements.findLast(
    (s) => s.kind === 'said' && s.text !== REWATCH_STATEMENT,
  ) ?? null
