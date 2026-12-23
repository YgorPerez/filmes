import { EXAMPLE_PATH, filmPath } from '#/content/paths'
import type { VisitorHomeData, VisitorHero } from '#/platform/visitor-home'
import { AppLink } from './ds/button'
import { buttonClass, HERO_FOCUS, PAGE_ACTION } from './ds/button-class'
import { cx } from './ds/cx'
import { HeroArt, HeroFade } from './ds/finder-hero'
import { Poster } from './ds/poster'
import { Stars } from './ds/stars'
import { Shelves } from './home'
import { useVisitorSignIn } from './visitor-sign-in'

// Hoje for a visitor (#2063, #2989, map #2937, D36): a title's art with what the Finder does and Entrar over it, which
// comes back here (`OpenPage`); an example of the Cartaz; then Nos cinemas and the Catálogo's most voted films by
// genre, drawn as Hoje draws a Dono's Prateleiras (`Shelves`) with the Catálogo's data alone. Each poster opens the
// film's page, open to her too. Its own chunk: a Dono's Hoje never loads it.

const VISITOR_HOME = {
  title: 'Entre e o Finder escolhe o filme da noite para o seu grupo',
  lead: 'Diga quem vai assistir. Ele monta uma lista e explica por que cada um vai gostar.',
  signIn: 'Entrar',
  /** Whose art it is. */
  art: 'Na imagem:',
  example: {
    title: 'O Cartaz de uma noite',
    lead: 'Um exemplo: Iara e Teo pediram uma comédia de até 2h.',
    more: 'Ver o exemplo inteiro',
  },
}

/** The first lines of the made-up night of `/exemplo` (`BillboardExample`),
 * as the Cartaz lists a film: no title or Pessoa of these exists. */
const EXAMPLE_FILMS = [
  {
    title: 'Sal & Ferrugem',
    facts: '2019 · 1h52',
    predicted: { value: 8.6, who: 'Iara' },
    reason: 'Iara deu 5 estrelas a As Horas Lentas, da mesma diretora.',
  },
  {
    title: 'Jardim Suspenso',
    facts: '2016 · 1h38',
    predicted: { value: 7.9, who: 'Iara' },
    reason: 'Está na lista de Teo no Letterboxd.',
  },
  {
    title: 'Cais 2',
    facts: '2018 · 1h45',
    predicted: { value: 8.3, who: 'Teo' },
    reason: 'Teo deu 4,5 estrelas ao primeiro Cais.',
  },
]

/** The page's column, the shell bar's own. */
const COLUMN =
  'mx-auto flex w-full max-w-page min-w-0 flex-col px-gutter min-[900px]:max-w-wide'

/** What the Finder does and Entrar, over a title's art: on a phone at the
 * foot of the picture, from 600px beside it. The room is dark in both themes, and with no art it holds
 * the Finder's F. */
function Invitation({ film }: { film: VisitorHero | null }) {
  const signIn = useVisitorSignIn() ?? '/entrar'
  return (
    <section
      aria-labelledby="convite"
      data-theme="dark"
      className="relative isolate flex min-h-[clamp(28rem,calc(100svh-9rem),40rem)] flex-col justify-end overflow-clip bg-canvas text-fg min-[600px]:min-h-[clamp(28rem,60svh,40rem)] min-[600px]:justify-center"
    >
      <HeroArt aside film={film ?? { id: '', title: '' }} />
      <HeroFade />
      <div className="bg-canvas min-[600px]:bg-transparent">
        <div className={cx(COLUMN, 'gap-4 min-[600px]:py-10')}>
          <h1
            id="convite"
            className="text-display text-balance font-stretch-condensed min-[600px]:max-w-1/2 min-[900px]:text-display-wide"
          >
            {VISITOR_HOME.title}
          </h1>
          <p className="text-body-l text-pretty min-[600px]:max-w-[min(50%,27rem)]">
            {VISITOR_HOME.lead}
          </p>
          <AppLink
            href={signIn}
            className={buttonClass({
              size: 'lg',
              className: cx(HERO_FOCUS, PAGE_ACTION, 'min-[600px]:max-w-80'),
            })}
          >
            {VISITOR_HOME.signIn}
          </AppLink>
          {film && (
            <p className="text-caption text-fg-2">
              {VISITOR_HOME.art}{' '}
              <AppLink
                href={filmPath(film.id)}
                className="inline-flex min-h-11 items-center text-fg underline underline-offset-3"
              >
                {film.title}
              </AppLink>
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

/** What the Finder answers: the first films of a made-up night, each with a
 * Nota prevista and one reason, and the way to the whole of it. */
function CartazExample() {
  const { example } = VISITOR_HOME
  return (
    <section aria-labelledby="exemplo" className="flex flex-col gap-3">
      <div>
        <h2 id="exemplo" className="text-title-m">
          {example.title}
        </h2>
        <p className="text-body-m text-fg-2">{example.lead}</p>
      </div>
      <ol className="grid rounded-md border border-line bg-raised min-[900px]:grid-cols-3">
        {EXAMPLE_FILMS.map((film, index) => (
          <li
            key={film.title}
            className="flex gap-3 border-line p-3 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l"
          >
            <Poster
              title={film.title}
              className="w-14 shrink-0 self-start rounded-sm"
            />
            <div className="min-w-0">
              <h3 className="text-title-s">
                <span className="text-fg-2 tabular-nums">{index + 1} </span>
                {film.title}
              </h3>
              <p className="text-caption text-fg-2 tabular-nums">
                {film.facts} ·{' '}
                <Stars
                  rating={film.predicted.value}
                  who={film.predicted.who}
                  predicted
                />
                <span aria-hidden="true" className="text-mark-ink">
                  {' '}
                  pra {film.predicted.who}
                </span>
              </p>
              <p className="mt-1 text-body-m text-pretty">{film.reason}</p>
            </div>
          </li>
        ))}
      </ol>
      <AppLink
        href={EXAMPLE_PATH}
        className={buttonClass({
          variant: 'secondary',
          className: 'w-full min-[600px]:w-auto min-[600px]:self-start',
        })}
      >
        {example.more}
      </AppLink>
    </section>
  )
}

/** Hoje for a visitor: the invitation, an example, then the Catálogo's
 * rows. */
export function VisitorHome({ home }: { home: VisitorHomeData }) {
  return (
    <main className="flex w-full min-w-0 flex-col gap-section overflow-x-clip bg-canvas font-ui text-fg">
      <Invitation film={home.hero} />
      <div className={cx(COLUMN, 'gap-section')}>
        <CartazExample />
        <Shelves shelves={home} />
      </div>
    </main>
  )
}
