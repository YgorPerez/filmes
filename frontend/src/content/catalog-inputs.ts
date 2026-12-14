import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const filmActionInput = input({
  action: 'acao',
  id: 'id',
  side: 'lado',
  rating: 'nota',
  replaces: 'substitui',
  text: 'texto',
})
export type FilmActionInput = ReturnType<typeof filmActionInput.read>
export type FilmActionCommand = Command<FilmActionInput>

export const nominateFromGalleryInput = input({
  session: 'sessao',
  film: 'filme',
})
export type NominateFromGalleryInput = ReturnType<
  typeof nominateFromGalleryInput.read
>
export type NominateFromGalleryCommand = Command<NominateFromGalleryInput>

export const markSeenInput = input(
  { film: 'filme', rating: 'nota' },
  { undo: 'desfazer' },
)
export type MarkSeenInput = ReturnType<typeof markSeenInput.read>
export type MarkSeenCommand = Command<MarkSeenInput>

export const toggleWatchlistInput = input({ film: 'filme', on: 'lista' })
export type ToggleWatchlistInput = ReturnType<typeof toggleWatchlistInput.read>
export type ToggleWatchlistCommand = Command<ToggleWatchlistInput>

export const showActionInput = input(
  {
    action: 'acao',
    now: 'agora',
    upTo: 'ate',
    person: 'pessoa',
    show: 'serie',
    back: 'voltar',
  },
  { episodes: 'episodio' },
)
export type ShowActionInput = ReturnType<typeof showActionInput.read>
export type ShowActionCommand = Command<ShowActionInput>
