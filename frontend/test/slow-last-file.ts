import type { AskedLanguage } from '@filmes/finder/ask-language'
import golden from '../../packages/finder/slow-file-golden.json' with { type: 'json' }
import { playbackFile } from '../server/playback-file'
import { hashOf } from './real-debrid'

/** The last file in her language, which one key was slow with and the other
 * refused. */
export const SLOW_FILE = playbackFile({ hash: hashOf('a'), index: 0 })

/** The answer whose time ended on that file, after another slow one: a play in
 * steps goes on to a third. The test of the app reads the same file. */
export const SLOW_STEP = golden
/** The file before it, slow with its one key. */
export const [SLOW_FIRST] = Object.keys(golden.failures) as [string]

/** What the resolver answers when none is left, with "Só estes" on. The test of the resolver
 * holds it to this (`slow-file-playback.test.ts`), and the ones of the players
 * start from it. */
export const SLOW_LAST_FILE = {
  error: 'no_source',
  tried: 1,
  failures: { [SLOW_FILE]: 'file_stalled' },
  asks: {
    message:
      'Tentamos 1 fonte deste título com áudio em português e nenhuma abriu. Quer assistir em outro idioma, só neste título?',
    languages: [{ code: 'en', label: 'Inglês' }],
  } satisfies AskedLanguage,
}
