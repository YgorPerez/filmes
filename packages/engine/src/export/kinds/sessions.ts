import { SESSIONS_FOLDER } from '../../sessions/file.ts'
import type { MyDataKind } from './kind.ts'

const FOLDER = `${SESSIONS_FOLDER}/`

export const sessions: MyDataKind = {
  kind: 'sessions',
  prefix: SESSIONS_FOLDER,
  about:
    'sessions/: as Sessões que você vê, com o pedido, as listas de cada versão, os Votos e o que cada um achou.',
  owns: (path, mine) =>
    path.startsWith(FOLDER) &&
    path.endsWith('.md') &&
    mine.sessions.has(path.slice(FOLDER.length, -'.md'.length)),
}
