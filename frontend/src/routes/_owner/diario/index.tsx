import { createFileRoute, redirect } from '@tanstack/react-router'
import { filmParam } from '#/content/catalog-search'
import { HISTORY_PATH } from '#/content/history-form'
import { FILM_RATING_ID } from '#/content/releases-address'

// The Diário gave way to the Histórico (#1743, map #1740): an old `/diario`
// link opens `/historico`, and `/diario?filme=<id>`, which registered the
// film, opens the film's page, where a Nota is a watch with its day.
export const Route = createFileRoute('/_owner/diario/')({
  beforeLoad: ({ search }) => {
    const film = filmParam((search as Record<string, unknown>).filme)
    throw redirect({
      href:
        film === undefined
          ? HISTORY_PATH
          : `/filme/${encodeURIComponent(film)}#${FILM_RATING_ID}`,
      statusCode: 301,
    })
  },
})
