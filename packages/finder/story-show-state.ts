import type { ShowState } from './show-state'
import { SHOW_PAGE, titleClient } from './story-titles'
import type { TitlePage } from './title-page'

// The site of a story where a série is said to be Pausado or Larguei (#4230):
// it keeps what she said, or refuses it, once the story lets it answer.

const FACTS = {
  paused: 'Você pausou esta série · 20 nov 2026',
  left: 'Você largou esta série · 20 nov 2026',
}

export function stateSite(state: ShowState | null = null) {
  let now = state
  let waits: (() => void)[] | undefined
  let refuses = false
  const page = (): TitlePage => ({
    ...SHOW_PAGE,
    you: SHOW_PAGE.you && {
      ...SHOW_PAGE.you,
      showState: now,
      facts: now ? [FACTS[now]] : [],
    },
  })
  return {
    /** What the site has. */
    now: () => now,
    /** It does not answer until `answer`. */
    hold() {
      waits = []
    },
    answer(refused = false) {
      refuses = refused
      for (const go of waits ?? []) go()
      waits = undefined
    },
    client: {
      ...titleClient(SHOW_PAGE),
      title: async () => page(),
      async showState(_person: string, _film: string, next: ShowState | null) {
        const line = waits
        if (line) await new Promise<void>((go) => line.push(go))
        if (refuses) {
          refuses = false
          throw Object.assign(new Error('refused'), { code: 'refused' })
        }
        now = next
        return { notice: '', page: page() }
      },
    },
  }
}

export type StateSite = ReturnType<typeof stateSite>
