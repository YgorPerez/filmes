import tmdbLogo from './tmdb-logo.svg?url'
import type { CreditSource, Credit } from '@filmes/engine'
import { AppLink } from './ds/button'
import type { ReactNode } from 'react'
import { PageHead } from './ds/page-head'

const CREDITS_PAGE = {
  brand: 'filmes',
  home: 'filmes, início',
  title: 'Créditos',
  lead: 'Os filmes, as capas e as notas vêm destas fontes. O aviso que cada uma pede fica aqui, não nos cards. Só a JustWatch aparece também em Onde assistir.',
  sources: 'Fontes',
} as const

/** What filmes takes from each source of the engine's `CREDITS`. */
const CREDIT_USES: Readonly<Record<CreditSource, string>> = {
  IMDb: 'Os filmes, o elenco, a nota e os votos, e as notas que cada Pessoa importa.',
  TMDB: 'As capas, os títulos em português e as sinopses.',
  JustWatch:
    'Onde cada filme está no Brasil (assinatura, grátis, aluguel e compra), pelo TMDB.',
  Wikidata:
    'Quem fez cada filme, séries, prêmios, a Criterion Collection, datas de estreia, subgêneros e classificação etária.',
  Wikipedia:
    'Os filmes da competição principal de Cannes, Berlim e Veneza, das páginas de cada edição.',
  MovieLens:
    'As notas de quem deu 4 ou mais a um filme e a outro, e as tags dos filmes que o Tag Genome 2021 não tem.',
  'Tag Genome': 'As tags dos filmes, que movem o Clima e o Parecido.',
  OMDb: 'A classificação etária, quando falta no Wikidata, e a nota da crítica dos primeiros filmes.',
  'Rotten Tomatoes': 'O Tomatometer, pelo OMDb, na linha do filme.',
  Metacritic: 'O Metascore, pelo OMDb, na linha do filme.',
  'Does the Dog Die': 'Os avisos de conteúdo ("um cachorro morre").',
  Trakt:
    'O histórico, as notas e a lista para ver que cada Pessoa importa. Quem conecta a conta recebe lá o que viu e a nota que deu.',
  Letterboxd:
    'O histórico, as notas e a lista para ver do export que cada Pessoa baixa.',
  Simkl:
    'O histórico, as notas e a lista para ver do backup que cada Pessoa baixa.',
  'TV Time':
    'Os filmes vistos, as notas e a lista para ver do export que cada Pessoa baixa.',
  YouTube: 'Os trailers, pelo link do card.',
}

// `/creditos` (#292): every source filmes reads, linked, with what it gives
// (`CREDIT_USES`) and the notice its terms ask for, word for word (`CREDITS`
// in the engine), its addresses as links. Open to anyone and reached from
// every page's footer: the route puts it in the app shell for a Dono and
// in `OutsideShell` for anyone else. TMDB's terms also ask for its logo,
// smaller than the "filmes" of the bar: its approved short logo, 14px
// high, is TMDB's name in the heading.

/** TMDB's approved "blue short" logo
 * (themoviedb.org/about/logos-attribution), the file as TMDB serves it.
 * It names the source, so the heading does not write "TMDB" twice. */
function TmdbLogo() {
  return (
    <img src={tmdbLogo} alt="TMDB" data-logo="tmdb" className="h-3.5 w-auto" />
  )
}

/** An address in a notice, up to a space or a parenthesis, without the
 * sentence's closing stop. */
const ADDRESS = /https?:\/\/[^\s()]+[^\s().,;]/g

/** The notice word for word, each address in it a link. */
function Notice({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(ADDRESS)) {
    const [url] = match
    parts.push(text.slice(last, match.index))
    parts.push(
      <AppLink
        key={match.index}
        href={url}
        className="tap-target text-ink-2 underline underline-offset-2 hover:text-ink"
      >
        {url}
      </AppLink>,
    )
    last = match.index + url.length
  }
  parts.push(text.slice(last))
  return (
    <p className="text-source text-pretty break-words text-ink-2">{parts}</p>
  )
}

/** The page itself, the column under the bar. */
export function Credits({ credits }: { credits: readonly Credit[] }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <PageHead title={CREDITS_PAGE.title} lead={CREDITS_PAGE.lead} />
      <ul aria-label={CREDITS_PAGE.sources} className="flex flex-col gap-xl">
        {credits.map(({ source, url, notice }) => (
          <li
            key={source}
            className="flex flex-col gap-xs border-t border-rule pt-lg"
          >
            <h2 className="font-display text-row-title">
              {/* A 44px target that takes the line's height in the layout,
                  so the name sits on its line. */}
              <AppLink
                href={url}
                className="tap-target -my-[11px] inline-flex min-h-touch items-center text-ink underline underline-offset-3"
              >
                {source === 'TMDB' ? <TmdbLogo /> : source}
              </AppLink>
            </h2>
            <p className="text-pretty text-ink-2">{CREDIT_USES[source]}</p>
            {notice && <Notice text={notice} />}
          </li>
        ))}
      </ul>
    </main>
  )
}
