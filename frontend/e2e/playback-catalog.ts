// Public catalogue coordinates for the synthetic Windows replay (#5567).
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const clover = 'tt7441658'
const bodyShow = 'tt8014982'
const rick = 'tt2861424'
const shows = [
  [clover, 'Black Clover', 2017, 'Q5287', 'ja', 'japonês'],
  [bodyShow, 'The Body', 2026, 'Q1860', 'en', 'inglês'],
  [rick, 'Rick and Morty', 2013, 'Q1860', 'en', 'inglês'],
] as const

// IMDb episode ids and numbering, TVmaze names and local air dates.
const cases = [
  [clover, 5, 13, 'tt54016008', 'Final Declaration', '2026-12-26'],
  [bodyShow, 1, 5, 'tt39312919', 'Faking It', '2026-11-11'],
  [bodyShow, 1, 6, 'tt39312924', 'Star Quality', '2026-11-11'],
  [rick, 1, 3, 'tt3333828', 'Anatomy Park', '2013-12-16'],
  [rick, 1, 4, 'tt3333830', 'M. Night Shaym-Aliens!', '2014-01-13'],
  [rick, 9, 3, 'tt43032926', 'Rick Fu Hustle', '2026-06-07'],
] as const

export function preparePlayback(database: string) {
  using db = new DatabaseSync(database)
  const show = db.prepare(
    "INSERT INTO filmes (id, titulo, ano, kind) VALUES (?, ?, ?, 'show')",
  )
  const language = db.prepare(
    "INSERT INTO idiomas_originais VALUES (?, ?, ?, ?, ?, 'TVmaze', '2026-12-30')",
  )
  for (const [id, name, year, item, code, label] of shows) {
    show.run(id, name, year)
    language.run('replay-' + id, id, item, code, label)
  }
  db.prepare("INSERT INTO generos_imdb VALUES (?, 1, 'Animation')").run(clover)
  const add = db.prepare(
    'INSERT INTO episodios (id, serie_id, temporada, numero, titulo, ano) VALUES (?, ?, ?, ?, ?, ?)',
  )
  // Finder counts distinct codes. Keep the earlier seasons as inert padding
  // except for the real T2E13, which must never resolve to Final Declaration.
  for (const [index, count] of [51, 51, 52, 16, 12].entries()) {
    const season = index + 1
    for (let n = 1; n <= count; n++) {
      if (season === 2 && n === 13)
        add.run('tt10074932', clover, 2, 13, 'The Red Thread of Fate', 2018)
      else
        add.run(`padding-${season}-${n}`, clover, season, n, 'Controle', null)
    }
  }

  const name = db.prepare(
    'INSERT INTO nomes_de_episodios (episodio_id, titulo) VALUES (?, ?)',
  )
  using cache = new DatabaseSync(join(dirname(database), 'filmes-cache.sqlite'))
  cache.exec(`CREATE TABLE IF NOT EXISTS respostas (
    fonte TEXT, chave TEXT, corpo TEXT, obtido_em TEXT, expira_em TEXT,
    PRIMARY KEY (fonte, chave))`)
  const dates = cache.prepare(
    "INSERT INTO respostas VALUES ('episode-dates', ?, ?, '2026-12-30', '2027-01-01')",
  )
  const seasons = Map.groupBy(cases, ([id, season]) => id + ':' + season)
  for (const [key, rows] of seasons) {
    const body = rows.map(([id, season, number, episode, title, date]) => {
      add.run(episode, id, season, number, title, Number(date.slice(0, 4)))
      name.run(episode, title)
      return { show: id, season, number, episode, date }
    })
    dates.run(key, JSON.stringify(body))
  }
}

export function replaySources(origin: string) {
  return cases.flatMap(([film, season, episode]) =>
    [48, 96].map((resolution) => ({
      household: 'casa-do-bruno',
      film,
      season,
      episode,
      resolution,
      url: origin + (resolution === 48 ? '/fixture.webm' : '/fixture-96.webm'),
    })),
  )
}
