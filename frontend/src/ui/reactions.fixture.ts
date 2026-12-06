import type { PublicCommentJson } from '@filmes/engine'
import type { ReactionsData } from '#/platform/reactions'

// Curtidas and comments for the stories (#602): Ana's entry, with Beto's
// comment and Carla's, edited, seen by Carla.

export const comment = (
  over: Partial<PublicCommentJson> = {},
): PublicCommentJson => ({
  id: '2026-11-20-1',
  target: 'diary:2026-11-20-1',
  author: 'beto',
  name: 'Beto',
  text: 'Que farol! A última meia hora segura a noite inteira.',
  written: '2026-11-20',
  edited: null,
  ...over,
})

export const REACTIONS_DATA: ReactionsData = {
  target: 'diary:2026-11-20-1',
  owner: 'ana',
  viewer: 'carla',
  hearts: 4,
  hearted: true,
  total: 2,
  more: false,
  comments: [
    comment(),
    comment({
      id: '2026-11-21-1',
      author: 'carla',
      name: 'Carla',
      text: 'Concordo. E a trilha, que some no fim.',
      written: '2026-11-21',
      edited: '2026-11-21',
    }),
  ],
}
