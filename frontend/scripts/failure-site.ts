// The site on this PC for one prepared failure (#2932): the app's own build and player over a copy of the engine's
// fixture, with the reported file as the source of a fixture title. No data of anyone, no key and no address of the
// real site reach it; the file's link goes to the server by its environment, never by a command line.

import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  acceptPlaybackTerms,
  audioProfile,
  audioProfileSet,
  makeEngine,
  PLAYBACK_TERMS,
  setFailureReportChoice,
  tvPosition,
  type Outcome,
} from '@filmes/engine'
import { signedUp } from '../../packages/engine/test/consent.ts'
import buildEngineFixture from '../../packages/engine/test/global-setup.ts'
import {
  FIXTURE_ENV,
  FIXTURE_TODAY,
  ROOT,
} from '../../packages/engine/test/paths.ts'
import { appEnv, startApp } from './anon-copy.ts'
import type { Play } from './failure-case.ts'

export const HOUSEHOLD = 'casa-do-bruno'
export const LOGIN = 'bruno@example.org'
const PERSON = 'bruno'
/** The fixture's episode the source is under (`playOf`). */
const EPISODE = { episode: 'tt9050732', season: 1, number: 2 }

/** The variables of the site over the copy in `site`. */
function siteEnv(site: string, port: number, sources: string) {
  return {
    ...appEnv(process.env, site, port),
    FILMES_CONFIG: join(site, 'config'),
    // The engine's own name for the database, which the app calls FILMES_DATABASE.
    FILMES_BANCO: join(site, 'filmes.sqlite'),
    FILMES_HOJE: FIXTURE_TODAY,
    FILMES_CATALOGO: join(ROOT, 'tests/fixture/catalogo'),
    FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    FILMES_REPORTS_DB: join(site, 'reports.sqlite'),
    FILMES_FAILURE_REPORTS: 'on',
    FILMES_SEED_SCRAPE: 'off',
    FILMES_OPENSUBTITLES_URL: `http://localhost:${port + 1}/opensubtitles-v3/`,
    FILMES_PLAYBACK_SOURCES: sources,
  }
}

/** Bruno, signed up, with the terms accepted, the reports on, and the play's
 * position and languages as the report has them. */
async function setUp(play: Play, env: Record<string, unknown>) {
  const engine = makeEngine(env as Record<string, string>)
  const ok = async <A>(running: Promise<Outcome<A>>) => {
    const outcome = await running
    if (outcome.exitCode !== 0)
      throw new Error(`the local site: ${outcome.output.error.message}`)
    return outcome.output
  }
  try {
    await ok(engine.run(signedUp({ sub: LOGIN, email: LOGIN, name: 'Bruno' })))
    const as = { owner: PERSON }
    const terms = {
      household: HOUSEHOLD,
      person: PERSON,
      version: PLAYBACK_TERMS.version,
      token: null,
    }
    await ok(engine.run(acceptPlaybackTerms(terms), as))
    await ok(
      engine.run(
        setFailureReportChoice({ person: PERSON, automatic: true }),
        as,
      ),
    )
    const { profile } = await ok(
      engine.run(audioProfile({ person: PERSON }), as),
    )
    await ok(
      engine.run(
        audioProfileSet({
          person: PERSON,
          profile: {
            ...profile,
            ...(play.audio && { preferredAudioLanguage: play.audio }),
            ...(play.subtitle && {
              subtitleLanguage: play.subtitle,
              subtitleFallbacks: [],
              subtitlesOnlyWhenAudioDiffers: false,
            }),
          },
          author: { name: 'Bruno', email: LOGIN },
        }),
        as,
      ),
    )
    if (play.position === 0) return
    const { film, episode } = play.target
    const at = (position?: number, revisions?: readonly number[]) =>
      ok(
        engine.run(
          tvPosition(
            { household: HOUSEHOLD },
            [PERSON],
            film,
            position,
            revisions,
            episode === undefined ? undefined : EPISODE,
          ),
          as,
        ),
      )
    const { revisions } = await at()
    await at(play.position * 1000, revisions)
  } finally {
    await engine.dispose()
  }
}

/** Starts the site for the case in `folder` and waits until it serves. */
export async function serveCase(
  folder: string,
  play: Play,
  port: number,
  say: (line: string) => void,
) {
  const site = join(folder, 'site')
  const env = siteEnv(
    site,
    port,
    readFileSync(join(folder, 'sources.json'), 'utf8'),
  )
  if (!existsSync(site)) {
    await buildEngineFixture()
    cpSync(process.env[FIXTURE_ENV]!, site, { recursive: true })
    try {
      await setUp(play, env)
    } catch (error) {
      // Half set up, the next try would take it as it is.
      rmSync(site, { recursive: true, force: true })
      throw error
    }
  }
  const stop = startApp(port, env, say)
  const origin = `http://localhost:${port}`
  const until = Date.now() + 60_000
  for (;;) {
    const answer = await fetch(`${origin}/saude`).catch(() => null)
    if (answer?.ok) return { origin, stop }
    if (Date.now() > until) {
      stop()
      throw new Error('the local site did not start in 60 s')
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}
