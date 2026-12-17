import { historyPreview, type HistoryPreview } from '#/ui/history-preview'
import { appHistoryWatchPage } from './lists'

// The link preview of a watch of her Histórico, the old Diário entry (#2000, map #1993, ADR 0015): read as a visitor,
// with no viewer and no Conta, so the Visibilidade decides what a bot may see exactly as it decides for anyone. A "só
// eu" watch, her Perfil closed, a Bloqueio or an Oculto mark, an import day or an engine that failed give no preview:
// the page keeps the root's default card, and the card's route draws the default card. Server only.

/** Her watch's address as the card's route takes it. */
const HANDLE = /^[\w-]{1,80}$/
const WATCH_ID = /^(?:[a-z_]+:[\w-]+|\d{4}-\d{2}-\d{2}-\d+)$/

/** Her watch `id`'s preview as a visitor reads it; null when he may not. */
export async function historyPreviewOf(
  handle: string,
  id: string,
): Promise<HistoryPreview | null> {
  if (!HANDLE.test(handle) || !WATCH_ID.test(id)) return null
  const page = await appHistoryWatchPage(handle, id, null)
  return page === null || page === 'unknown' ? null : historyPreview(page)
}

/** `/u/<handle>/historico/<id>` as `viewer` reads it, with the watch's
 * preview as a visitor reads it: the page Ana reads of her own "só eu"
 * watch has no preview, as a bot's. */
export async function historyWatchWithPreview(
  handle: string,
  id: string,
  viewer: string | null,
) {
  const [page, visitor] = await Promise.all([
    appHistoryWatchPage(handle, id, viewer),
    viewer === null ? null : appHistoryWatchPage(handle, id, null),
  ])
  if (page === null || page === 'unknown') return page
  const seen = viewer === null ? page : visitor
  const preview =
    seen === null || seen === 'unknown' ? null : historyPreview(seen)
  return { ...page, preview }
}

/** The response of `/cartao/historico.jpg?pessoa=<handle>&id=<id>`: her
 * watch's card, or the default card for one a visitor may not see. */
export async function historyCardResponse(request: Request): Promise<Response> {
  const [{ cardResponse, defaultCardResponse }, { HistoryLinkCard }] =
    await Promise.all([
      import('./card-image'),
      import('#/ui/ds/history-link-card'),
    ])
  const query = new URL(request.url).searchParams
  const preview = await historyPreviewOf(
    query.get('pessoa') ?? '',
    query.get('id') ?? '',
  )
  if (preview === null) return defaultCardResponse(request)
  return cardResponse(request, {
    card: preview.card,
    component: HistoryLinkCard,
    props: preview.card.shows,
  })
}
