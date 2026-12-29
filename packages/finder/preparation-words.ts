// What every player says while the debrid downloads the file it waits for (#4669),
// and what it asks once nobody can tell how that goes. The Android port
// (PreparationWords.kt) says the same: preparation-words-golden.json holds what
// both tests read.

/** What the wait is over: nothing yet, where the title `starts` by itself or, in a
 * browser that may refuse to start it, only `opens`; or a film on the screen. */
export type WaitsOver = 'starts' | 'opens' | 'playing' | 'paused'

const thing = (episode?: boolean) => (episode ? 'episódio' : 'filme')

export function preparingNote(over: WaitsOver, episode?: boolean) {
  const what = thing(episode)
  const then = {
    starts: `O ${what} começa sozinho quando ele estiver pronto.`,
    opens: `O ${what} abre aqui quando ele estiver pronto.`,
    playing: `O ${what} continua, e a troca acontece quando ele estiver pronto.`,
    paused: `O ${what} fica em pausa, e a troca acontece quando ele estiver pronto.`,
  }[over]
  return `O serviço de debrid está preparando o arquivo. ${then}`
}

/** The question once nobody can tell, and its answers, in the order shown. */
export const UNKNOWN_PREPARATION =
  'O serviço de debrid não diz como está o arquivo.'
export const PREPARATION_CHOICES = {
  again: 'Tentar novamente',
  next: 'Próxima fonte',
} as const

/** What the server says of the file the play waits for: its id, whether this look
 * told nothing, and whether none did for so long that she is asked. */
export type Preparing = { fileId?: string; unsure?: true; unknown?: true }

/** How long a player lets pass between two looks, and how long after Finder's last
 * answer she is asked, once the look under way is over. While Finder answers and the
 * debrid has no news, the server counts, by a rule of its own. */
export const LOOK_MS = 10_000
export const UNANSWERED_MS = 2 * 60_000
