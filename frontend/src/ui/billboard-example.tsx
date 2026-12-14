import {
  type EvidenceStrength,
  EvidenceKey,
  EvidenceLine,
  EvidenceText,
} from './ds/evidence-line'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Poster } from './ds/poster'
import { BrandBar } from './outside-shell'
import { SessionFrame } from './session-frame'
import { PriceSticker, ShelfLabel, Sticker } from './session-marks'

// The example `/entrar` links to (#1178): one night's Cartaz, written here
// and nowhere else. The films, the Presentes and every line are made up
// (the fixture's world: Iara, Teo, Helena Prado), so no real Pessoa's
// taste and no real Sessão ever show to a visitor. The three films are the
// ones `/entrar` draws in its small Cartaz (`login.tsx`).

type ExampleLine = {
  /** Whose Evidência it is. */
  person: string
  strength: EvidenceStrength
  /** The engine's wording, without the name. */
  text: string
  source: string
}

type ExampleVote = {
  person: string
  /** Where she put the film in her Ordem ("1º"). */
  place: string
}

type ExampleFilm = {
  title: string
  /** Year, length and genres. */
  facts: readonly string[]
  /** Each Presente's Nota prevista; nobody is guessed. */
  predicted: readonly { person: string; value: string }[]
  lines: readonly ExampleLine[]
  /** The Presentes the app knows nothing of about this film. */
  withoutFact: readonly string[]
  votes: readonly ExampleVote[]
}

const FILMS: readonly ExampleFilm[] = [
  {
    title: 'Sal & Ferrugem',
    facts: ['2019', '1h52', 'Aventura', 'Comédia'],
    predicted: [
      { person: 'Iara', value: '8,6' },
      { person: 'Teo', value: '8,1' },
    ],
    lines: [
      {
        person: 'Iara',
        strength: 'strong',
        text: 'deu 10 de 10 a As Horas Lentas (2021), também de Helena Prado',
        source: 'Letterboxd da Iara',
      },
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta',
        source: 'Wikidata',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '1º' },
      { person: 'Teo', place: '1º' },
    ],
  },
  {
    title: 'Jardim Suspenso',
    facts: ['2016', '1h38', 'Comédia', 'Romance'],
    predicted: [{ person: 'Iara', value: '7,9' }],
    lines: [
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'está na lista do Letterboxd',
        source: 'Letterboxd do Teo',
      },
      {
        person: 'Iara',
        strength: 'moderate',
        text: 'deu 9 de 10 a Pequenos Milagres (2014); das 500 pessoas que deram 8 ou mais a ele, 62% fizeram o mesmo com este',
        source: 'MovieLens',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '2º' },
      { person: 'Teo', place: '3º' },
    ],
  },
  {
    title: 'Cais 2',
    facts: ['2018', '1h45', 'Comédia'],
    predicted: [{ person: 'Teo', value: '8,3' }],
    lines: [
      {
        person: 'Teo',
        strength: 'strong',
        text: 'deu 9 de 10 a Cais (2015), da mesma série',
        source: 'Trakt do Teo',
      },
    ],
    withoutFact: ['Iara'],
    votes: [
      { person: 'Iara', place: '3º' },
      { person: 'Teo', place: '2º' },
    ],
  },
]

const EXAMPLE = {
  back: 'Entrar',
  overline: 'Exemplo',
  title: 'O Cartaz de uma noite',
  lead: 'É isto que o filmes responde quando alguém pede um filme: a lista, o porquê de cada um e os Votos de quem vai assistir. Esta noite é inventada, com filmes e pessoas que não existem.',
  /** The night's request, as the Cartaz says it. */
  request: {
    items: ['Iara e Teo', 'até 2h', 'pra rir', 'ninguém viu'],
    speech: 'uma comédia pra sexta, que a gente ainda não viu',
  },
  tonight: {
    label: 'Hoje é este',
    title: FILMS[0]!.title,
    reason: 'O que teve mais sins: Iara e Teo votaram sim.',
  },
  filmsLabel: 'Os filmes da noite',
  predicted: 'previsto',
  why: 'Por que cada um vai gostar',
  /** A Presente with no Fato about the film: said, never guessed. */
  withoutFact: (person: string) =>
    `${person}: sem fato sobre este filme. O filmes diz quando não sabe.`,
  votes: 'Votos',
  yes: 'sim',
  /** "Iara: sim, em 1º lugar", for a screen reader. */
  voteLabel: (vote: ExampleVote) =>
    `${vote.person}: sim, em ${vote.place} lugar`,
  dropped:
    'Saiu da lista: Sessão Maldita. Iara votou não, e um não basta para trocar o filme.',
  films: FILMS,
  cta: {
    title: 'Monte o Cartaz da sua noite',
    lead: 'Entre, diga quem vai ver e o clima, e o filmes responde assim, com o gosto de vocês.',
    signIn: 'Entrar com Google',
    /** For a Dono who opened the example logged in. */
    home: 'Ir para Hoje',
  },
} as const

// "Ver um exemplo", from `/entrar` (#1178): one night's Cartaz for a
// visitor to read before signing in, in the pieces the Cartaz is drawn
// with (the request's line, the film's number, the Evidência line with its
// Força and Fonte, the velvet "sim"). It is read-only: no Trocar, no Já vi,
// no vote to send, and every link leads out of it. Its night is made up
// here: it never reads a Pessoa or a Sessão, so
// the page needs no server and no Dono. The covers are the written ones,
// so it loads no image.

/** Hoje é este: the film the Votos led to, and why. */
function ExampleTonight() {
  const { tonight } = EXAMPLE
  return (
    <section
      aria-labelledby="exemplo-hoje"
      className="flex flex-col gap-1 rounded-md border border-line bg-raised p-4"
    >
      <h2 id="exemplo-hoje" className="text-overline text-fg-2 uppercase">
        {tonight.label}
      </h2>
      <p className="text-title-m font-stretch-condensed">{tonight.title}</p>
      <p className="text-body-m text-pretty text-fg-2">{tonight.reason}</p>
    </section>
  )
}

/** Each Presente's Voto on a film: her name, the velvet "sim" and where
 * she put it in her Ordem. */
function ExampleVotes({ votes }: { votes: readonly ExampleVote[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-overline text-fg-2 uppercase">{EXAMPLE.votes}</h4>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {votes.map((vote) => (
          <li key={vote.person} className="text-control-s">
            <span className="sr-only">{EXAMPLE.voteLabel(vote)}</span>
            <span
              aria-hidden="true"
              className="inline-flex items-center gap-1.5"
            >
              {vote.person}
              <Sticker kind="yes">{EXAMPLE.yes}</Sticker>
              <span className="text-fg-2 tabular-nums">{vote.place}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The "Por que" of a film: one Evidência line per Presente, then who the
 * app knows nothing of. */
function ExampleWhy({ film }: { film: ExampleFilm }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-title-s">{EXAMPLE.why}</h4>
      <ul className="flex flex-col gap-2">
        {film.lines.map((line) => (
          <EvidenceLine
            key={line.person}
            strength={line.strength}
            source={line.source}
          >
            <strong className="font-semibold">{line.person}</strong>
            {': '}
            <EvidenceText text={line.text} />
          </EvidenceLine>
        ))}
      </ul>
      {film.withoutFact.map((person) => (
        <p key={person} className="text-caption text-pretty text-fg-2">
          {EXAMPLE.withoutFact(person)}
        </p>
      ))}
    </div>
  )
}

/** One film of the list: its number and written cover, its facts, the
 * Nota prevista of whoever has one, the "Por que" and the Votos. */
function ExampleFilmCard({
  film,
  position,
}: {
  film: ExampleFilm
  position: number
}) {
  return (
    <li className="grid grid-cols-[88px_1fr] gap-x-4 gap-y-3 rounded-md border border-line bg-raised p-4 min-[900px]:grid-cols-[128px_1fr]">
      <Poster
        title={film.title}
        className="self-start min-[900px]:row-span-2"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="flex items-start gap-2 text-title-m font-stretch-condensed">
          <PriceSticker compact>{position}</PriceSticker>
          <span className="min-w-0 text-balance">{film.title}</span>
        </h3>
        <p className="text-caption text-fg-2">{film.facts.join(' · ')}</p>
        {film.predicted.length > 0 && (
          <p className="text-control-s text-mark-ink tabular-nums">
            {[
              EXAMPLE.predicted,
              ...film.predicted.map((p) => `${p.person} ${p.value}`),
            ].join(' · ')}
          </p>
        )}
      </div>
      <div className="col-span-2 flex flex-col gap-4 min-[900px]:col-span-1 min-[900px]:col-start-2">
        <ExampleWhy film={film} />
        <ExampleVotes votes={film.votes} />
      </div>
    </li>
  )
}

/** What the visitor does next: the page's one velvet button. */
function ExampleNext({ signedIn }: { signedIn: boolean }) {
  const { cta } = EXAMPLE
  return (
    <section
      aria-labelledby="exemplo-entrar"
      className="flex flex-col items-start gap-3 border-t border-line pt-6"
    >
      <h2 id="exemplo-entrar" className="text-title-m">
        {cta.title}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">{cta.lead}</p>
      <AppLink
        href={signedIn ? '/' : '/auth/google'}
        className={buttonClass({ className: 'w-full sm:w-auto' })}
      >
        {signedIn ? cta.home : cta.signIn}
      </AppLink>
    </section>
  )
}

export function BillboardExample({
  signedIn = false,
}: {
  /** A Dono opened it: the way out leads to Hoje, not to the sign-in. */
  signedIn?: boolean
}) {
  const { request } = EXAMPLE
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <BrandBar column="max-w-page" />
      <SessionFrame
        back={signedIn ? EXAMPLE.cta.home : EXAMPLE.back}
        backTo={signedIn ? '/' : '/entrar'}
      >
        <header className="flex flex-col gap-2">
          <p className="text-overline text-fg-2 uppercase">
            {EXAMPLE.overline}
          </p>
          <h1 className="text-display text-balance font-stretch-condensed">
            {EXAMPLE.title}
          </h1>
          <p className="text-body-m text-pretty text-fg-2">{EXAMPLE.lead}</p>
        </header>
        <ShelfLabel items={request.items} note={request.speech} />
        <ExampleTonight />
        <section
          aria-labelledby="exemplo-filmes"
          className="flex flex-col gap-3"
        >
          <h2 id="exemplo-filmes" className="text-title-m">
            {EXAMPLE.filmsLabel}
          </h2>
          <EvidenceKey />
          <ol className="flex flex-col gap-3">
            {EXAMPLE.films.map((film, index) => (
              <ExampleFilmCard
                key={film.title}
                film={film}
                position={index + 1}
              />
            ))}
          </ol>
          <p className="text-caption text-pretty text-fg-2">
            {EXAMPLE.dropped}
          </p>
        </section>
        <ExampleNext signedIn={signedIn} />
      </SessionFrame>
    </div>
  )
}
