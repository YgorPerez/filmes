// @vitest-environment happy-dom
// The Galeria's rating mode before the JavaScript (#1280): for herself a
// cover is a link to the film page's Nota scale; for another Pessoa it
// never is, since that scale writes the Dono's Nota: it opens a form that
// posts hers to Pronto's address, a Nota only (#1542).
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vite-plus/test'
import { ratingField } from '#/content/rating-form'
import type { RatingModeView } from '#/platform/gallery-rating'
import { GALLERY_PAGE } from './gallery.fixture'
import { GalleryRatingScreen } from './gallery-rating'

const viewOf = (self: boolean): RatingModeView => ({
  kind: 'page',
  person: self ? 'iara' : 'teo',
  name: self ? 'Iara' : 'Teo',
  self,
  rated: 8,
  needed: 20,
  imported: false,
  gallery: {
    films: GALLERY_PAGE.films,
    total: GALLERY_PAGE.total,
    next: 'cursor',
    options: GALLERY_PAGE.options,
  },
})

const plain = (self: boolean) =>
  new DOMParser().parseFromString(
    renderToString(
      <GalleryRatingScreen
        gallery={GALLERY_PAGE}
        view={viewOf(self)}
        search={self ? {} : { pessoa: 'teo' }}
      />,
    ),
    'text/html',
  )

const film = GALLERY_PAGE.films[0]!

it('links her own covers to the film page’s Nota scale', () => {
  const doc = plain(true)
  expect(doc.querySelector(`a[href="/filme/${film.id}#sua-nota"]`)).toBeTruthy()
})

it('never sends a cover for another Pessoa to the film page’s scale', () => {
  const doc = plain(false)
  expect(doc.querySelector('a[href*="#sua-nota"]')).toBeNull()
  const select = doc.querySelector(`select[name="${ratingField(film.id)}"]`)
  const form = select?.closest('form')
  expect(form?.getAttribute('method')).toBe('post')
  expect(form?.getAttribute('action')).toBe(
    '/galeria/avaliar/enviar?pessoa=teo',
  )
  // Seen is said with a Nota (#1542): no "Vi, sem nota" form.
  expect(doc.querySelector(`button[name="visto.${film.id}"]`)).toBeNull()
})
