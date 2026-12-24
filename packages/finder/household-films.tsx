// The Coleção and Queremos ver of a Casa a Dono has authorized (#2988), in
// `manage.tsx`: the films, each taken off with a tap and a question, and the
// search that puts one more in, as the site's folds.
import { useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import {
  HOUSEHOLD_PAGE,
  type OwnedFilm,
  type WantedFilm,
} from './household-page'
import type { Search } from './list-editor'
import { ListRow } from './page-parts'
import { ask } from './question'
import { Cover, titled } from './social-parts'
import { TitleFinder } from './title-finder'

type Part = 'colecao' | 'lista'

const WORDS = {
  colecao: {
    empty: 'A Casa ainda não tem títulos em disco ou em arquivo.',
    remove: (title: string) => `Tirar ${title} da Coleção`,
    search: 'Título para a Coleção',
  },
  lista: {
    empty: 'Nenhum título em Queremos ver ainda.',
    remove: (title: string) => `Tirar ${title} de Queremos ver`,
    search: 'Título para Queremos ver',
  },
} as const

const FORMATS = [
  ['disco', 'Em disco'],
  ['arquivo', 'Em arquivo'],
] as const

const lineOf = (film: OwnedFilm | WantedFilm) =>
  'format' in film
    ? HOUSEHOLD_PAGE.formats[film.format]
    : `${film.addedByName} pôs na lista`

type Save = (command: Record<string, unknown>) => void

/** A film: a tap asks, then takes it off. */
function FilmRow({
  part,
  film,
  save,
}: {
  part: Part
  film: OwnedFilm | WantedFilm
  save: Save
}) {
  const words = WORDS[part]
  return (
    <ListRow
      title={titled(film)}
      detail={lineOf(film)}
      leading={
        <Cover film={film.film} title={film.title} poster={film.poster} />
      }
      mark="×"
      accessibilityLabel={words.remove(film.title)}
      onPress={() =>
        ask({
          title: words.remove(film.title) + '?',
          text: 'A mudança vale para toda a Casa.',
          answers: [
            {
              text: 'Tirar',
              danger: true,
              onPress: () => save({ action: part + '-tirar', film: film.film }),
            },
          ],
        })
      }
    />
  )
}

export function HouseholdFilms({
  part,
  films,
  search,
  save,
}: {
  part: Part
  /** Null when it could not be read. */
  films: readonly (OwnedFilm | WantedFilm)[] | null
  /** None without a profile on the device: it searches as her. */
  search?: Search
  save: Save
}) {
  const [format, setFormat] = useState<string>('disco')
  const words = WORDS[part]
  if (films === null)
    return <Text className={body}>{HOUSEHOLD_PAGE.unread}</Text>
  return (
    <View className="gap-3">
      {films.length === 0 && <Text className={body}>{words.empty}</Text>}
      {films.map((film) => (
        <FilmRow key={film.film} part={part} film={film} save={save} />
      ))}
      {search && (
        <>
          {part === 'colecao' && (
            <View className="flex-row flex-wrap gap-2">
              {FORMATS.map(([value, name]) => (
                <Choice
                  key={value}
                  selected={format === value}
                  onPress={() => setFormat(value)}
                >
                  <Text className={label}>{name}</Text>
                </Choice>
              ))}
            </View>
          )}
          <TitleFinder
            label={words.search}
            television={Platform.isTV}
            search={search}
            taken={films.map(({ film }) => film)}
            pick={({ id }) =>
              save({
                action: part + '-por',
                film: id,
                ...(part === 'colecao' && { format }),
              })
            }
          />
        </>
      )}
    </View>
  )
}
