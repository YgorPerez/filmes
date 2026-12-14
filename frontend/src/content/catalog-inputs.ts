import { input, type Command } from './mutation-input'

export const filmActionInput = input({
  action: 'acao',
  id: 'id',
  side: 'lado',
  rating: 'nota',
  replaces: 'substitui',
  text: 'texto',
  day: 'dia',
  unknownDay: 'nao-lembro',
  rewatch: 'revisto',
  thought: 'achou',
  spoiler: 'spoiler',
  onlyMe: 'so-eu',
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
