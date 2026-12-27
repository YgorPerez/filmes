import { Effect } from 'effect'
import type {
  PicturedReason,
  Reason,
  ReasonPicture,
} from '../evidence/reasons.ts'
import type { PictureOf } from '../evidence/ruler.ts'
import { filmText } from '../evidence/wording.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { displayTitleSql } from './title.ts'

// What the picture of a reason shows (#4527): ids and names, from the Catálogo alone. No page waits for TMDB here:
// the card asks for each image by its id (`reason-image.ts`).

const TITLES = `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano
  FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?1))`

/** Reads the titles of all the `asked` at once, and gives what draws each. */
export const reasonPictures = (asked: ReadonlyArray<PictureOf | null>) =>
  Effect.gen(function* () {
    const ids = new Set(
      asked.flatMap((picture) =>
        picture === null || picture.kind === 'people' ? [] : picture.titles,
      ),
    )
    const rows =
      ids.size === 0
        ? []
        : yield* (yield* Sqlite).read((db) =>
            db.all(TITLES, JSON.stringify([...ids])),
          )
    const named = new Map(
      rows.map((row) => {
        const id = text(row, 'id')
        const title = filmText(text(row, 'titulo'), numOrNull(row, 'ano'))
        return [id, { id, title }] as const
      }),
    )
    return (picture: PictureOf | null): ReasonPicture | null =>
      picture === null || picture.kind === 'people'
        ? picture
        : {
            ...picture,
            titles: picture.titles.flatMap((id) => named.get(id) ?? []),
          }
  })

/** Her reasons with their pictures. */
export const withPictures = (reasons: ReadonlyArray<PicturedReason>) =>
  Effect.map(
    reasonPictures(reasons.map(({ picture }) => picture)),
    (drawn): ReadonlyArray<Reason> =>
      reasons.map((reason) => ({ ...reason, picture: drawn(reason.picture) })),
  )
