import type { Bonus, ChoiceSettingsJson, ChoiceValues } from '@filmes/engine'
import {
  bonusField,
  CHOICE_ACTION,
  CHOICE_PATH,
  linkField,
  minimumField,
  RATING_STEPS,
  stepValue,
  VOTE_STEPS,
  WEIGHT_STEPS,
  type ChoiceDone,
  type ChoiceRefusal,
} from '#/content/choice-settings'
import type { ReactNode } from 'react'
import { myTastePath } from '#/content/my-taste-tabs'
import { CHOICE, CHOICE_DONE, CHOICE_REFUSALS } from './choice-settings.copy'
import { formatNumber } from './kit/format-number'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { PostForm } from './kit/post-form'
import { Alert, PlainNotice } from './kit/status'
import { Section, SelectField, Submit } from './person-parts'

// Como o app escolhe (#1000, map #985): Meu gosto's screen where she sets
// the Candidate minimums, the weight of each elo and the bonuses, each a
// list of steps with today's value marked "padrão", and "Voltar ao padrão".
// Built with today's primitives; the Você tab restyles it.

type Option = { value: string; label: string }

/** Meu gosto's Ajustes tab (#1044). */
const ADJUSTMENTS_PATH = myTastePath('afinar', 'ajustes')

/** The steps, each labelled, the default marked; a saved value off the
 * steps comes in as "Outro". */
const options = (
  steps: readonly number[],
  label: (value: number, index: number) => string,
  standard: number,
  current: number,
  mark = true,
): Option[] => {
  const listed = steps.map((value, index) => ({
    value: stepValue(value),
    label:
      mark && stepValue(value) === stepValue(standard)
        ? CHOICE.standard(label(value, index))
        : label(value, index),
  }))
  return listed.some((o) => o.value === stepValue(current))
    ? listed
    : [
        ...listed,
        {
          value: stepValue(current),
          label: CHOICE.other(formatNumber(current)),
        },
      ]
}

const ratingLabel = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 1 })

/** The weight steps of a default: its multiples, in words, the default
 * being "Padrão" itself; a default of 0 takes the multiples of 1. */
const weightOptions = (standard: number, current: number) =>
  options(
    WEIGHT_STEPS.map((m) => (standard === 0 ? m : m * standard)),
    (_, index) => CHOICE.weights[index] ?? '',
    standard,
    current,
    false,
  )

/** How many values are off the default. */
const changedCount = (values: ChoiceValues, defaults: ChoiceValues) => {
  const pairs: Array<[number, number]> = [
    ...(['film', 'show'] as const).flatMap((kind) =>
      (['min_rating', 'min_votes'] as const).map((key): [number, number] => [
        values[kind][key],
        defaults[kind][key],
      ]),
    ),
    ...Object.keys(defaults.links).map((link): [number, number] => [
      values.links[link] ?? 0,
      defaults.links[link] ?? 0,
    ]),
    ...(Object.keys(defaults.bonuses) as Bonus[]).map(
      (bonus): [number, number] => [
        values.bonuses[bonus],
        defaults.bonuses[bonus],
      ],
    ),
  ]
  return pairs.filter(([a, b]) => stepValue(a) !== stepValue(b)).length
}

function Minimums({ settings }: { settings: ChoiceSettingsJson }) {
  const { values, defaults } = settings
  const { minimums } = CHOICE
  return (
    <Section id="minimos" title={minimums.title} lead={minimums.lead}>
      {(['film', 'show'] as const).map((kind) => (
        <fieldset key={kind} className="flex flex-col gap-lg">
          <legend className="mb-md font-display text-body font-bold">
            {minimums[kind]}
          </legend>
          <SelectField
            name={minimumField(kind, 'min_rating')}
            label={minimums.rating}
            hint={minimums.ratingHint}
            options={options(
              RATING_STEPS,
              ratingLabel,
              defaults[kind].min_rating,
              values[kind].min_rating,
            )}
            defaultValue={stepValue(values[kind].min_rating)}
          />
          <SelectField
            name={minimumField(kind, 'min_votes')}
            label={minimums.votes}
            hint={minimums.votesHint}
            options={options(
              VOTE_STEPS,
              (votes) => minimums.votesOption(formatNumber(votes)),
              defaults[kind].min_votes,
              values[kind].min_votes,
            )}
            defaultValue={stepValue(values[kind].min_votes)}
          />
        </fieldset>
      ))}
    </Section>
  )
}

function Weights({
  id,
  title,
  lead,
  note,
  entries,
}: {
  id: string
  title: string
  lead: string
  /** A line under the lead, with its link. */
  note?: ReactNode
  entries: ReadonlyArray<{
    name: string
    label: readonly [string, string]
    value: number
    standard: number
  }>
}) {
  return (
    <Section id={id} title={title} lead={lead}>
      {note}
      {entries.map(({ name, label: [label, hint], value, standard }) => (
        <SelectField
          key={name}
          name={name}
          label={label}
          hint={hint}
          options={weightOptions(standard, value)}
          defaultValue={stepValue(value)}
        />
      ))}
    </Section>
  )
}

/** Each elo's weight, hers and the default. */
const linkEntries = ({ values, defaults }: ChoiceSettingsJson) =>
  Object.keys(defaults.links).map((link) => ({
    name: linkField(link),
    label: CHOICE.links.labels[link] ?? [link, ''],
    value: values.links[link] ?? 0,
    standard: defaults.links[link] ?? 0,
  }))

/** Each bonus's weight, hers and the default. */
const bonusEntries = ({ values, defaults }: ChoiceSettingsJson) =>
  (Object.keys(defaults.bonuses) as Bonus[]).map((bonus) => ({
    name: bonusField(bonus),
    label: CHOICE.bonuses.labels[bonus],
    value: values.bonuses[bonus],
    standard: defaults.bonuses[bonus],
  }))

/** "Voltar ao padrão", once something is off the default. */
function ResetForm() {
  return (
    <PostForm
      action={CHOICE_ACTION}
      label={CHOICE.reset}
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <p className="text-meta text-ink-2">{CHOICE.resetLead}</p>
          <input type="hidden" name="acao" value="padrao" />
          <Submit disabled={busy}>{CHOICE.reset}</Submit>
        </>
      )}
    </PostForm>
  )
}

/** The screen: what she changed, the three sections in one form, and
 * "Voltar ao padrão" when something is off the default. */
export function ChoiceSettingsScreen({
  settings,
  done,
  refusal,
}: {
  /** Null when the engine could not read them. */
  settings: ChoiceSettingsJson | null
  done?: ChoiceDone
  refusal?: ChoiceRefusal
}) {
  if (settings === null)
    return (
      <Screen title={CHOICE.title} lead={CHOICE.lead} back={YOU_BACK}>
        <Alert>{CHOICE.unavailable}</Alert>
      </Screen>
    )
  const { values, defaults } = settings
  const changed = changedCount(values, defaults)
  return (
    <Screen title={CHOICE.title} lead={CHOICE.lead} back={YOU_BACK}>
      {done && <PlainNotice>{CHOICE_DONE[done]}</PlainNotice>}
      {refusal && <Alert>{CHOICE_REFUSALS[refusal]}</Alert>}
      <p className="text-meta text-ink-2">{CHOICE.changed(changed)}</p>
      <PostForm
        // The lists start from her values: a post that changes them
        // (Salvar, Voltar ao padrão) builds them anew.
        key={JSON.stringify(values)}
        action={CHOICE_ACTION}
        label={CHOICE.title}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <Minimums settings={settings} />
            <Weights
              id="elos"
              title={CHOICE.links.title}
              lead={CHOICE.links.lead}
              note={<AdjustmentsNote />}
              entries={linkEntries(settings)}
            />
            <Weights
              id="bonus"
              title={CHOICE.bonuses.title}
              lead={CHOICE.bonuses.lead}
              entries={bonusEntries(settings)}
            />
            <Submit variant="primary" disabled={busy}>
              {CHOICE.save}
            </Submit>
          </>
        )}
      </PostForm>
      {changed > 0 && <ResetForm />}
    </Screen>
  )
}

/** The elos' word on the Ajustes (#1044): the same elos, tuned for her
 * taste alone, on Meu gosto's Ajustes tab. */
function AdjustmentsNote() {
  const { adjustments } = CHOICE.links
  return (
    <p className="text-meta text-ink-2">
      {adjustments.text}{' '}
      <a
        href={ADJUSTMENTS_PATH}
        className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
      >
        {adjustments.link}
      </a>
    </p>
  )
}

/** Meu gosto's way to the screen, in the Gosto tab. */
export function ChoiceSettingsLink() {
  return (
    <a
      href={CHOICE_PATH}
      className="flex flex-col gap-xs rounded-card border border-rule bg-surface p-xl"
    >
      <span className="font-display text-title">{CHOICE.link}</span>
      <span className="text-meta text-ink-2">{CHOICE.linkLead}</span>
    </a>
  )
}
