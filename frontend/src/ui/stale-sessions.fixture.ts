// Two stale Sessões for the stories and the test of `stale-sessions.tsx`:
// one with the film confirmed for tonight, one without.
import type { StaleSession } from '@filmes/engine'

export const STALE: StaleSession[] = [
  {
    id: '2026-11-21-teo',
    date: '2026-11-21',
    attendees: ['bruno', 'teo'],
    tonight: { film: 'tt1', title: 'O Farol de Areia' },
  },
  {
    id: '2026-11-18-iara',
    date: '2026-11-18',
    attendees: ['bruno', 'iara'],
    tonight: null,
  },
]
