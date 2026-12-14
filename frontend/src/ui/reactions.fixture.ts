import type { PublicCommentJson } from '@filmes/engine'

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
