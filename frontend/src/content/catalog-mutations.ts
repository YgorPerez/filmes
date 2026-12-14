import { createServerFn } from '@tanstack/react-start'
import {
  filmActionInput,
  nominateFromGalleryInput,
  markSeenInput,
  toggleWatchlistInput,
  showActionInput,
} from './catalog-inputs'
import { submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

const filmActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      film: string
      input: ReturnType<typeof filmActionInput.read>
    }) => ({ film: data.film, input: filmActionInput.decode(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveFilmAction } = await import('#/platform/film-actions')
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
    const { serveNominateFromGallery } =
      await import('#/platform/gallery-nominate')
    return serveNominateFromGallery({ ...requestContext(), data })
  })
export const nominateFromGallerySubmit = submit(
  nominateFromGalleryMutation,
  nominateFromGalleryInput.read,
)

const markSeenMutation = createServerFn({ method: 'POST' })
  .validator(markSeenInput.decode)
  .handler(async ({ data }) => {
    const { serveMarkSeen } = await import('#/platform/gallery-seen')
    return serveMarkSeen({ ...requestContext(), data })
  })
export const markSeenSubmit = submit(markSeenMutation, markSeenInput.read)

const toggleWatchlistMutation = createServerFn({ method: 'POST' })
  .validator(toggleWatchlistInput.decode)
  .handler(async ({ data }) => {
    const { serveToggleWatchlist } =
      await import('#/platform/gallery-watchlist')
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
