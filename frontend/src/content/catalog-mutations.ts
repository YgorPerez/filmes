import { input, type Command, submit, segment } from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from './mutation-context'

const filmActionInput = input({
  action: 'acao',
  id: 'id',
  side: 'lado',
  rating: 'nota',
  replaces: 'substitui',
  text: 'texto',
})
export type FilmActionInput = ReturnType<typeof filmActionInput.read>
export type FilmActionCommand = Command<FilmActionInput>

const nominateFromGalleryInput = input({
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

const toggleWatchlistInput = input({ film: 'filme', on: 'lista' })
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

const filmActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      film: string
      input: ReturnType<typeof filmActionInput.read>
    }) => ({ film: data.film, input: filmActionInput.decode(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveFilmAction } = await import('#/platform/film-page')
    return serveFilmAction(
      { ...requestContext(), data: data.input },
      parameter(data.film),
    )
  })
export const filmActionSubmit = submit(filmActionMutation, (form, url) => ({
  film: segment(url, 2),
  input: filmActionInput.read(form),
}))

const nominateFromGalleryMutation = createServerFn({ method: 'POST' })
  .validator(nominateFromGalleryInput.decode)
  .handler(async ({ data }) => {
    const { serveNominateFromGallery } = await import('#/platform/nominate')
    return serveNominateFromGallery({ ...requestContext(), data })
  })
export const nominateFromGallerySubmit = submit(
  nominateFromGalleryMutation,
  nominateFromGalleryInput.read,
)

const markSeenMutation = createServerFn({ method: 'POST' })
  .validator(markSeenInput.decode)
  .handler(async ({ data }) => {
    const { serveMarkSeen } = await import('#/platform/catalog-search')
    return serveMarkSeen({ ...requestContext(), data })
  })
export const markSeenSubmit = submit(markSeenMutation, markSeenInput.read)

const toggleWatchlistMutation = createServerFn({ method: 'POST' })
  .validator(toggleWatchlistInput.decode)
  .handler(async ({ data }) => {
    const { serveToggleWatchlist } = await import('#/platform/catalog-search')
    return serveToggleWatchlist({ ...requestContext(), data })
  })
export const toggleWatchlistSubmit = submit(
  toggleWatchlistMutation,
  toggleWatchlistInput.read,
)

const showActionMutation = createServerFn({ method: 'POST' })
  .validator(showActionInput.decode)
  .handler(async ({ data }) => {
    const { serveShowAction } = await import('#/platform/show-progress')
    return serveShowAction({ ...requestContext(), data })
  })
export const showActionSubmit = submit(showActionMutation, showActionInput.read)
