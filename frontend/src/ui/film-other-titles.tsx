import { countriesLine, OTHER_TITLES } from '@filmes/finder/other-titles'
import { FoldRead } from './film-fold-read'
import { otherTitlesQuery } from './other-titles-query'

/** "Outros títulos" (#3815), closed on the page of a film or a series: each
 * name it has in other countries, over the countries that use it. */
export function FilmOtherTitles({ film }: { film: string }) {
  return (
    <FoldRead
      title={OTHER_TITLES.title}
      failed={OTHER_TITLES.failed}
      query={otherTitlesQuery(film)}
    >
      {(titles) => (
        <ul>
          {titles.map((other) => (
            <li
              key={other.title}
              className="border-b border-line py-2 break-words last:border-b-0"
            >
              {/* `bdi`: a title in Arabic reads from the right, and starts
                  where the others do. */}
              <bdi lang={other.language ?? undefined} className="text-body-m">
                {other.title}
              </bdi>
              <p className="text-caption text-fg-2">{countriesLine(other)}</p>
            </li>
          ))}
        </ul>
      )}
    </FoldRead>
  )
}
