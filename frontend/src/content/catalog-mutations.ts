import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const filmActionInput = input({
  action: 'acao',
  id: 'id',
  side: 'lado',
  rating: 'nota',
  replaces: 'substitui',
  text: 'texto',
})
const filmActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      film: string
      input: ReturnType<typeof filmActionInput.read>
    }) => ({ film: data.film, fields: filmActionInput.validate(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveFilmAction } = await import('#/platform/film-actions')
    return serveFilmAction(context(data.fields), parameter(data.film))
  })
export const filmActionSubmit = submit(filmActionMutation, (form, url) => ({
  film: segment(url, 2),
  input: filmActionInput.read(form),
}))

const nominateFromGalleryInput = input({ session: 'sessao', film: 'filme' })
const nominateFromGalleryMutation = createServerFn({ method: 'POST' })
  .validator(nominateFromGalleryInput.validate)
  .handler(async ({ data }) => {
    const { serveNominateFromGallery } =
      await import('#/platform/gallery-nominate')
    return serveNominateFromGallery(context(data))
  })
export const nominateFromGallerySubmit = submit(
  nominateFromGalleryMutation,
  nominateFromGalleryInput.read,
)

const markSeenInput = input(
  { film: 'filme', rating: 'nota' },
  { undo: 'desfazer' },
)
const markSeenMutation = createServerFn({ method: 'POST' })
  .validator(markSeenInput.validate)
  .handler(async ({ data }) => {
    const { serveMarkSeen } = await import('#/platform/gallery-seen')
    return serveMarkSeen(context(data))
  })
export const markSeenSubmit = submit(markSeenMutation, markSeenInput.read)

const toggleWatchlistInput = input({ film: 'filme', on: 'lista' })
const toggleWatchlistMutation = createServerFn({ method: 'POST' })
  .validator(toggleWatchlistInput.validate)
  .handler(async ({ data }) => {
    const { serveToggleWatchlist } =
      await import('#/platform/gallery-watchlist')
    return serveToggleWatchlist(context(data))
  })
export const toggleWatchlistSubmit = submit(
  toggleWatchlistMutation,
  toggleWatchlistInput.read,
)

const showActionInput = input(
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
const showActionMutation = createServerFn({ method: 'POST' })
  .validator(showActionInput.validate)
  .handler(async ({ data }) => {
    const { serveShowAction } = await import('#/platform/show-progress')
    return serveShowAction(context(data))
  })
export const showActionSubmit = submit(showActionMutation, showActionInput.read)
