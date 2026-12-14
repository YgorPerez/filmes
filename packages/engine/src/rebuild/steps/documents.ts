import { Effect } from 'effect'
import { loadPerson } from '../../people/facts.ts'
import { readPeople } from '../../people/people.ts'
import type { Step } from './Step.ts'
import { loadDiary } from '../../social/diary-database.ts'
import { loadFollows } from '../../social/follows.ts'
import { loadSessions } from '../../sessions/database.ts'
import { loadEpisodes } from '../../episodes/facts.ts'
import { loadFavorites } from '../../people/favorites.ts'
import { loadFilmLists } from '../../social/list-tables.ts'
import { loadHeartsComments } from '../../social/reactions-tables.ts'
import { loadImdb } from '../../imports/imdb.ts'
import { loadLetterboxd } from '../../imports/letterboxd.ts'
import { loadSimkl } from '../../imports/simkl.ts'
import { loadTrakt } from '../../imports/trakt.ts'

// `10_pessoas`: every Pessoa file of filmes-dados.

export const people: Step = {
  name: '10_pessoas',
  load: (db) =>
    Effect.flatMap(readPeople, (all) =>
      Effect.forEach(all, (person) => loadPerson(db, person), {
        discard: true,
      }),
    ),
}

// `15_diario`: every Diário entry (#592), with its Fato. After the Pessoas,
// whose sync never touches a Diário Fato.

export const diary: Step = {
  name: '15_diario',
  load: loadDiary,
}

// Seguir (#597): every `follows/<slug>.md` of filmes-dados into `follows`.

export const follows: Step = {
  name: '11_follows',
  load: loadFollows,
}

// `40_sessoes`: every Session file, with its Feedback Fatos.

export const sessions: Step = {
  name: '40_sessoes',
  load: (db) => Effect.asVoid(loadSessions(db)),
}

// `episodios_vistos`: every Pessoa's episode history (#513), after the
// imports and the Sessions, whose Notas of a show a derived Nota yields to.

export const episodes: Step = {
  name: 'episodios_vistos',
  load: loadEpisodes,
}

// `72_favorites`: every Pessoa's Favoritos (#660), for "Nos Favoritos de"
// on the film page (#1174).

export const favorites: Step = {
  name: '72_favorites',
  load: loadFavorites,
}

// `70_film_lists`: every Lista (#595), for the Feed.

export const filmLists: Step = {
  name: '70_film_lists',
  load: loadFilmLists,
}

// Curtidas e Comentários públicos (#601): every `hearts/<slug>.md` into
// `hearts` and every comment under `comments/` into `public_comments`.

export const heartsComments: Step = {
  name: '71_hearts_comments',
  load: loadHeartsComments,
}

// `31_letterboxd`, `32_trakt`, `33_imdb` and `34_simkl`: the Pessoas' stored imports,
// through the same loaders the import commands use.

export const letterboxd: Step = {
  name: '31_letterboxd',
  load: (db) => loadLetterboxd(db),
}

export const trakt: Step = { name: '32_trakt', load: loadTrakt }

export const imdb: Step = { name: '33_imdb', load: loadImdb }

export const simkl: Step = { name: '34_simkl', load: loadSimkl }
