import { fullCrew, type Engine } from '@filmes/engine'
import type { CrewSection } from '@filmes/finder/full-crew'
import { DEPARTMENT_WORDS, jobWords } from './crew-words'
import type { Log } from './title-page'

// "Ver toda a equipe" (#3814) in words, for the site and the phone: the Catálogo's part alone, the same for anyone. Who
// may open the title is the caller's to check. Server only.

/** Everyone who worked on title `id`; `unknown` out of the Catálogo, null
 * when the engine failed (logged). */
export async function fullCrewView(
  engine: Engine,
  id: string,
  log: Log,
): Promise<readonly CrewSection[] | 'unknown' | null> {
  const outcome = await engine.run(fullCrew({ film: id }))
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_target') return 'unknown'
    log(outcome)
    return null
  }
  return outcome.output.departments.map(({ department, people }) => ({
    title: DEPARTMENT_WORDS[department],
    people: people.map(({ tmdbId, id: page, name, photo, jobs }) => ({
      key: tmdbId,
      ...(page !== null && { id: page }),
      name,
      ...(photo !== null && { photo }),
      jobs: jobWords(jobs),
    })),
  }))
}
