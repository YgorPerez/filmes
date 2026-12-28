import type { SocialRoute } from './social-parts'
import { TO_WATCH } from './to-watch-words.ts'

/** What a page is called on the way back to it ("‹ Amigos"). */
export const PAGE_NAMES: Readonly<Record<SocialRoute['kind'], string>> = {
  profile: 'Perfil',
  list: 'Lista',
  block: 'Títulos',
  diary: 'Diário',
  reactions: 'Comentários',
  follows: 'Seguidores',
  import: 'Importar histórico',
  stats: 'Estatísticas',
  review: 'Retrospectiva',
  history: 'Diário',
  lists: 'Listas',
  favorites: 'Favoritos',
  people: 'Adicionar amigos',
  toWatch: TO_WATCH.title,
}

/** Where Voltar goes from the top page of `stack`: the page under it, or
 * `first`, the one the stack opened over. */
export function backName(
  stack: readonly SocialRoute[],
  first: string,
  initial?: SocialRoute,
) {
  if (initial && !stack.length) return 'Título'
  const under = stack.at(-2) ?? initial
  if (!under) return first
  return under.kind === 'follows' && under.side === 'following'
    ? 'Seguindo'
    : PAGE_NAMES[under.kind]
}
