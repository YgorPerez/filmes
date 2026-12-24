import type { CardSends } from './card-marks'

/** A server that says yes to every mark. */
export const STORY_SENDS: CardSends = {
  seen: async (_, said) => ({
    mark: said === 'rewatch' ? 'seen' : said,
    undo: ['seen:1'],
  }),
  undo: async () => ({ mark: null, undo: [] }),
  unsee: async () => ({ due: Date.now() + 10_000 }),
  restore: async () => ({}),
  newList: async () => ({}),
  list: async (_, on) => ({ watchlist: on ? 'filmes' : null }),
}
