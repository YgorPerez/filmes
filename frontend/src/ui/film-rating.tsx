import { FilmForm } from './film-form'
import type { FilmPageViewer } from '@filmes/engine'
import { StarScale } from './ds/star-scale'
import { starsLabel } from '@filmes/finder/stars'
import { FILM_ACTIONS, type Kind, declaredOf } from './film-declared'
import { shortDate } from './dates'
import { derived } from './film-marks'
import {
  VETO_OFFER_MAX,
  sideOfRating,
  sideOfReaction,
  type StatementSide,
  STATEMENT_SIDES,
} from '#/content/person-action'
import { type FilmNotice } from '#/content/film-search'
import { useState, useId } from 'react'
import { Sheet } from './ds/sheet'
import { buttonClass, CHOSEN_CHECKED } from './ds/button-class'
import { TextField } from './ds/field'
import { TextArea } from './ds/text-area'
import { Button } from './ds/button'
import { Icon } from './ds/icons'

/** Her Nota, 1 to 10, in one tap; a change edits the current one in place. */
export function RatingForm({
  action,
  rating,
}: {
  action: string
  rating: FilmPageViewer['rating']
}) {
  return (
    <FilmForm
      values={{ acao: 'nota', substitui: rating ? rating.id : undefined }}
      action={action}
    >
      {(busy) => (
        <>
          <StarScale
            label={
              rating
                ? derived(rating)
                  ? 'Nota calculada pelos episódios: ' +
                    starsLabel(rating.value)
                  : FILM_ACTIONS.ratingNow(rating.value, shortDate(rating.date))
                : FILM_ACTIONS.yourRating
            }
            submit="nota"
            value={rating?.value ?? null}
            disabled={busy}
          />
        </>
      )}
    </FilmForm>
  )
}

/** Under her Nota (#1542): the Declarado she wrote, with Editar, or the field to write one, open; and right after a Nota,
 * the same in the sheet "Quer dizer por quê?", which closing skips. With a Nota from 1 to 3, "Nunca mais quer ver?" comes
 * after the why, answered or skipped, never beside it (#1592). */
export function FilmWhy({
  action,
  kind,
  viewer,
  rating,
  notice,
}: {
  action: string
  kind: Kind
  viewer: FilmPageViewer
  rating: number
  notice?: FilmNotice
}) {
  const declared = declaredOf(viewer)
  const vetoPending =
    rating <= VETO_OFFER_MAX && !viewer.vetoes.some((v) => v.onFilm)
  const { asked, setAsked, skipped, skipWhy } = useWhyAsk(
    notice,
    rating,
    declared,
    vetoPending,
  )
  const showVeto = vetoPending && (declared !== null || skipped)
  const side = sideOfRating(rating)
  return (
    <>
      {declared ? (
        <Declared action={action} kind={kind} declared={declared} />
      ) : (
        (!skipped || !vetoPending) && (
          <div className="flex flex-col gap-3">
            <h3 className="text-title-s">{FILM_ACTIONS.why}</h3>
            <StatementForm
              action={action}
              kind={kind}
              side={side}
              onSkip={vetoPending ? skipWhy : undefined}
            />
          </div>
        )
      )}
      {/* While the sheet asks, the page's Veto would be the same form twice. */}
      {showVeto && asked === null && <VetoOffer action={action} kind={kind} />}
      {/* Only while asked: closed, its forms would be the page's twice. */}
      {asked && (
        <WhyAskSheet
          asked={asked}
          action={action}
          kind={kind}
          side={side}
          skipWhy={skipWhy}
          close={() => setAsked(null)}
        />
      )}
    </>
  )
}

/** Each new Nota opens the sheet once; the answer that comes back from it (a Declarado, a Veto) is another notice, which
 * closes it. Set while rendering, when what the page says changes, not in an effect. */
function useWhyAsk(
  notice: FilmNotice | undefined,
  rating: number,
  declared: ReturnType<typeof declaredOf>,
  vetoPending: boolean,
) {
  const shouldAsk = notice === 'nota' && declared === null
  const key = `${notice ?? ''}|${rating}|${declared?.id ?? ''}`
  const [asked, setAsked] = useState<'why' | 'veto' | null>(
    shouldAsk ? 'why' : null,
  )
  const [skipped, setSkipped] = useState(false)
  const [askedFor, setAskedFor] = useState(key)
  if (askedFor !== key) {
    setAskedFor(key)
    setAsked(shouldAsk ? 'why' : null)
    setSkipped(false)
  }
  /** "Agora não" on the why: the Veto's turn, if there is one. */
  const skipWhy = () => {
    setSkipped(true)
    setAsked((now) => (now === 'why' && vetoPending ? 'veto' : null))
  }
  return { asked, setAsked, skipped, skipWhy }
}

/** The sheet after a Nota: "Quer dizer por quê?", then the Veto's turn. */
function WhyAskSheet({
  asked,
  action,
  kind,
  side,
  skipWhy,
  close,
}: {
  asked: 'why' | 'veto'
  action: string
  kind: Kind
  side: ReturnType<typeof sideOfRating>
  skipWhy: () => void
  close: () => void
}) {
  const why = asked === 'why'
  return (
    <Sheet
      open
      onClose={why ? skipWhy : close}
      title={why ? FILM_ACTIONS.why : FILM_ACTIONS.vetoAsk[kind]}
      description={why ? FILM_ACTIONS.whyHint : undefined}
    >
      <div className="flex flex-col gap-5">
        {why ? (
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            onSkip={skipWhy}
          />
        ) : (
          <VetoOffer action={action} kind={kind} onSkip={close} />
        )}
      </div>
    </Sheet>
  )
}

/** The Declarado she wrote, how it counts, and Editar, which opens the form with it. */
function Declared({
  action,
  kind,
  declared,
}: {
  action: string
  kind: Kind
  declared: NonNullable<ReturnType<typeof declaredOf>>
}) {
  const side = sideOfReaction(declared.reaction)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-m">
        {FILM_ACTIONS.declared(declared.text)}{' '}
        <span className="text-fg-2">{FILM_ACTIONS.counts[side]}</span>
      </p>
      <details className="group">
        <summary
          className={buttonClass({
            variant: 'quiet',
            className: 'w-fit min-w-11 cursor-pointer list-none px-0',
          })}
        >
          {FILM_ACTIONS.edit}
        </summary>
        <div className="pt-2">
          <StatementForm
            action={action}
            kind={kind}
            side={side}
            text={declared.text}
            replaces={declared.id}
          />
        </div>
      </details>
    </div>
  )
}

/** "Nunca mais quer ver?", after a Nota from 1 to 3: the Veto of the film, with its reason, as the Nunca mais was (#400). In
 * the sheet (`onSkip`), the sheet's title asks it, and "Agora não" closes. */
function VetoOffer({
  action,
  kind,
  onSkip,
}: {
  action: string
  kind: Kind
  onSkip?: () => void
}) {
  return (
    <FilmForm
      values={{ acao: 'vetar' }}
      action={action}
      className={`flex flex-col gap-3${onSkip ? '' : ' border-t border-line pt-4'}`}
    >
      {(busy) => (
        <>
          {!onSkip && (
            <p className="text-title-s">{FILM_ACTIONS.vetoAsk[kind]}</p>
          )}
          <TextField
            name="texto"
            maxLength={200}
            label={FILM_ACTIONS.vetoText}
            hint={FILM_ACTIONS.vetoHint[kind]}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} variant="danger">
              <Icon name="exclude" size={20} />
              {FILM_ACTIONS.veto}
            </Button>
            {onSkip && (
              <Button type="button" onClick={onSkip} variant="quiet">
                {FILM_ACTIONS.skip}
              </Button>
            )}
          </div>
        </>
      )}
    </FilmForm>
  )
}

/** A Declarado about the film: what she thinks, and whether it counts for
 * it, against it or neither (misto). `replaces` edits one she wrote. */
function StatementForm({
  action,
  kind,
  side,
  text,
  replaces,
  onSkip,
}: {
  action: string
  kind: Kind
  side: StatementSide
  text?: string
  replaces?: string
  onSkip?: () => void
}) {
  return (
    <FilmForm
      values={{ acao: 'declarar', substitui: replaces ? replaces : undefined }}
      action={action}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <TextArea
            name="texto"
            required
            rows={2}
            defaultValue={text}
            label={FILM_ACTIONS.statement[kind]}
            hint={FILM_ACTIONS.statementHint}
          />
          <StatementSides side={side} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} variant="secondary">
              {FILM_ACTIONS.state}
            </Button>
            {onSkip && (
              <Button type="button" onClick={onSkip} variant="quiet">
                {FILM_ACTIONS.skip}
              </Button>
            )}
          </div>
        </>
      )}
    </FilmForm>
  )
}

function StatementSides({ side }: { side: StatementSide }) {
  const sideId = useId()
  return (
    <div
      role="radiogroup"
      aria-labelledby={sideId}
      className="flex flex-wrap items-center gap-2"
    >
      <span id={sideId} className="text-caption text-fg-2">
        {FILM_ACTIONS.side}
      </span>
      {STATEMENT_SIDES.map((value) => (
        <Side key={value} value={value} defaultChecked={value === side}>
          {FILM_ACTIONS.sides[value]}
        </Side>
      ))}
    </div>
  )
}

/** For, misto or against: a radio whose box is the whole 44px pill, the chosen one in bold and with the check, never the
 * colour alone, in the one chosen look (`ds/chosen.ts`, #1423). */
function Side({
  value,
  defaultChecked,
  children,
}: {
  value: string
  defaultChecked?: boolean
  children: string
}) {
  return (
    <label
      className={`group/side inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border-(length:--border-width-stroke) border-line-strong bg-raised px-3.5 text-control-s text-fg ${CHOSEN_CHECKED} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink`}
    >
      <input
        type="radio"
        name="lado"
        value={value}
        defaultChecked={defaultChecked}
        className="sr-only"
      />
      <Icon
        name="check"
        size={16}
        className="hidden group-has-checked/side:block"
      />
      {children}
    </label>
  )
}
