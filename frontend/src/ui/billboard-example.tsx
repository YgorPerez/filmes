import { buttonClass } from './ds/button-class'
import { EvidenceKey, EvidenceLine, EvidenceText } from './ds/evidence-line'
import { Poster } from './ds/poster'
import { SiteFooter } from './kit/site-footer'
import { BrandBar } from './outside-shell'
import { SessionFrame } from './session-frame'
import { PriceSticker, ShelfLabel, Sticker } from './session-marks'
import {
  EXAMPLE,
  type ExampleFilm,
  type ExampleVote,
} from './billboard-example.copy'

// "Ver um exemplo", from `/entrar` (#1178): one night's Cartaz for a
// visitor to read before signing in, in the pieces the Cartaz is drawn
// with (the request's line, the film's number, the Evidência line with its
// Força and Fonte, the velvet "sim"). It is read-only: no Trocar, no Já vi,
// no vote to send, and every link leads out of it. Its night is made up
// (`billboard-example.copy.ts`): it never reads a Pessoa or a Sessão, so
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
      <a
        href={signedIn ? '/' : '/auth/google'}
        className={buttonClass({ className: 'w-full sm:w-auto' })}
      >
        {signedIn ? cta.home : cta.signIn}
      </a>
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
      <SiteFooter />
    </div>
  )
}
