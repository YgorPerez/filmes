import type { AskedLanguage } from '@filmes/finder/ask-language'
import { playbackFile } from '../server/playback-file'
import { hashOf } from './real-debrid'

/** The last file in her language, which one key was slow with and the other
 * refused. */
export const SLOW_FILE = playbackFile({ hash: hashOf('a'), index: 0 })

/** What the resolver answers then, with "Só estes" on. The test of the resolver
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
