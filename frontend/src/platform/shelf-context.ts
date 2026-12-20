import { setupGuide, type Engine } from '@filmes/engine'

/** The same labels for the first page, its continuation and either Finder
 * client. The rating scale's minimum never controls access to a shelf. */
export async function shelfContext(engine: Engine, person: string) {
  const result = await engine.run(setupGuide({ person, connected: false }), {
    owner: person,
  })
  const setup = result.exitCode === 0 ? result.output : null
  const invite =
    setup?.ratings === 0 &&
    setup.steps.some(
      (step) => step.step === 'taste' && !step.done && !step.skipped,
    )
  function title(slug: string, original: string) {
    if (!setup?.ratings) {
      if (slug === 'para-voce') return 'Filmes do catálogo'
      if (slug === 'series') return 'Séries do catálogo'
    }
    return original
  }
  return { invite, title }
}
