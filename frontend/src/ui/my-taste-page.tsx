import { type MyTastePart, importsPath, personPath } from '#/content/paths'
import {
  readProblemParam,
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
} from '#/content/person-action'
import {
  BlockedPeople,
  ProfileSwitch,
  HiddenNotice,
  ModerationStatus,
} from './profile'
import { GuestTasteInvite } from './guest-link'
import { Connections } from './connections'
import { FailureReportSwitch } from './failure-report-choice'
import { GUEST_IMPORT } from './import-status'
import { MyDataDownload, RestorePackage } from './my-data'
import type { MyTasteData } from './my-taste-queries'
import type { MyTasteSearch } from '#/content/owner'
import { PersonScreen } from './people'
import { ProgramList } from './household'
import { choiceSettingsSubmit } from '#/content/people-mutations'
import type { Bonus, ChoiceSettingsJson, ChoiceValues } from '@filmes/engine'
import { CHOICE, CHOICE_DONE, CHOICE_REFUSALS } from './account-labels'
import { formatNumber } from './ds/nota'
import { Screen } from './ds/page-head'
import { LinkList } from './ds/fold-row'
import { YOU_BACK } from './dates'
import { ValidatedForm } from './post-form'
import { Alert, PlainNotice } from './ds/notice'
import { SelectField, Submit } from './person-parts'
import { Section } from './section-parts'
import { usePreviewedWeight } from './link-weight-preview'

// Como o app escolhe (#1000, map #985): Meu gosto's screen where she sets the Candidate minimums, the weight of each
// elo and the bonuses, each a list of steps with today's value marked "padrão", and "Voltar ao padrão". Built with
// today's primitives; the Você tab restyles it. The elo weights took the place of the Ajuste (#1300): each weighs
// only her own Evidências, also in a group, and changing one opens the preview of her top 10 (#544).

type Option = { value: string; label: string }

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

type WeightEntry = {
  /** The elo, for the preview; none on a bonus. */
  link?: string
  name: string
  label: readonly [string, string]
  value: number
  standard: number
}

function WeightField({ entry }: { entry: WeightEntry }) {
  const {
    link = '',
    name,
    label: [label, hint],
    value,
    standard,
  } = entry
  const { onChange, panel } = usePreviewedWeight(link, stepValue(value))
  return (
    <div className="flex flex-col gap-sm">
      <SelectField
        name={name}
        label={label}
        hint={hint}
        options={weightOptions(standard, value)}
        defaultValue={stepValue(value)}
        onChange={entry.link === undefined ? undefined : onChange}
      />
      {panel}
    </div>
  )
}

function Weights({
  id,
  title,
  lead,
  entries,
}: {
  id: string
  title: string
  lead: string
  entries: ReadonlyArray<WeightEntry>
}) {
  return (
    <Section id={id} title={title} lead={lead}>
      {entries.map((entry) => (
        <WeightField key={entry.name} entry={entry} />
      ))}
    </Section>
  )
}

/** Each elo's weight, hers and the default. */
const linkEntries = ({ values, defaults }: ChoiceSettingsJson) =>
  Object.keys(defaults.links).map((link) => ({
    link,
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
function ResetForm({ person }: { person?: string }) {
  return (
    <ValidatedForm
      submit={choiceSettingsSubmit}
      values={{ acao: 'padrao', pessoa: person }}
      action={CHOICE_ACTION}
      label={CHOICE.reset}
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <p className="text-meta text-ink-2">{CHOICE.resetLead}</p>

          <Submit disabled={busy}>{CHOICE.reset}</Submit>
        </>
      )}
    </ValidatedForm>
  )
}

type ChoiceSettingsScreenProps = {
  /** Null when the engine could not read them. */
  settings: ChoiceSettingsJson | null
  /** Set when a Dono sets them for another Pessoa (#1300). */
  other?: boolean
  done?: ChoiceDone
  refusal?: ChoiceRefusal
}

/** Whose screen it is, its title and where Voltar leads. */
function choiceHead(
  settings: ChoiceSettingsScreenProps['settings'],
  other: ChoiceSettingsScreenProps['other'],
) {
  const person = other === true ? settings?.person : undefined
  const back =
    person === undefined
      ? YOU_BACK
      : { href: personPath(person, false), label: settings?.name ?? person }
  const title =
    person === undefined ? CHOICE.title : CHOICE.titleOf(settings?.name ?? '')
  return { person, back, title }
}

/** The screen: what she changed, the three sections in one form, and
 * "Voltar ao padrão" when something is off the default. */
export function ChoiceSettingsScreen({
  settings,
  other,
  done,
  refusal,
}: ChoiceSettingsScreenProps) {
  const { person, back, title } = choiceHead(settings, other)
  if (settings === null)
    return (
      <Screen title={title} lead={CHOICE.lead} back={back}>
        <Alert>{CHOICE.unavailable}</Alert>
      </Screen>
    )
  const { values, defaults } = settings
  const changed = changedCount(values, defaults)
  return (
    <Screen title={title} lead={CHOICE.lead} back={back}>
      {done && <PlainNotice>{CHOICE_DONE[done]}</PlainNotice>}
      {refusal && <Alert>{CHOICE_REFUSALS[refusal]}</Alert>}
      <p className="text-meta text-ink-2">{CHOICE.changed(changed)}</p>
      <ValidatedForm
        submit={choiceSettingsSubmit}
        values={{ pessoa: person }}
        // The lists start from her values: a post that changes them
        // (Salvar, Voltar ao padrão) builds them anew.
        key={JSON.stringify(values)}
        action={CHOICE_ACTION}
        label={title}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <Minimums settings={settings} />
            <Weights
              id="elos"
              title={CHOICE.links.title}
              lead={CHOICE.links.lead}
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
      </ValidatedForm>
      {changed > 0 && <ResetForm person={person} />}
    </Screen>
  )
}

/** Meu gosto's way to the screen, in the Gosto tab. */
function ChoiceSettingsLink() {
  // A menu row with its chevron, as Você's (#1456): it leads to a page.
  return (
    <LinkList
      items={[{ href: CHOICE_PATH, label: CHOICE.link, hint: CHOICE.linkLead }]}
    />
  )
}

// Meu gosto (map #218), the logged-in Dono's own Pessoa page, in two tabs (#926, #1419): Gosto (her glance,
// Favoritos, Notas, taste and Programas) and O que você disse (her Vetos, Declarados and Relatos, #1300); and the two
// pages Você leads to that were tabs of it (#1419): Dados e apps (the connector and the setup guide's leftovers,
// "Seus dados" with its download, #605, and restore, #642) and Conta (her name, her Perfil's switch, #594,
// her browsers' Avisos, #582, who keeps her, whom she blocks, #604, her connected phones and apps, #2112, and Excluir
// minha conta). Each loads only what it
// shows; the notice of her hidden Perfil is on every one.

type MyTastePageProps = {
  person: string
  part: MyTastePart
  search: MyTasteSearch
  data: MyTasteData
}

export function MyTastePage({ person, part, search, data }: MyTastePageProps) {
  const { feito, erro, em, campo, item, perfil, programa } = search
  const { page, moderation, profile, programs, restore } = data
  return (
    <PersonScreen
      slug={person}
      page={page}
      tab={part}
      start={data.start}
      trakt={data.trakt}
      pending={data.pending}
      taste={data.taste}
      push={data.push}
      profile={
        profile && (
          <ProfileSwitch
            handle={profile.handle}
            open={profile.public}
            showHistory={profile.showHistory}
            notice={perfil}
          />
        )
      }
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      saved={item}
      programs={
        <>
          <ChoiceSettingsLink />
          <ProgramList programs={programs} answer={programa} />
        </>
      }
      myData={<MyDataPart search={search} restore={restore} />}
      banner={
        <Banner person={person} search={search} hidden={moderation.hidden} />
      }
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      {data.reports !== undefined && (
        <FailureReportSwitch initial={data.reports} />
      )}
      <BlockedPeople count={moderation.blocked?.length ?? null} />
      <Connections list={data.connections} />
    </PersonScreen>
  )
}

/** "Seus dados": the download, with the restore under it (#605, #642). */
function MyDataPart({
  search,
  restore,
}: {
  search: MyTasteSearch
  restore: MyTasteData['restore']
}) {
  return (
    <MyDataDownload>
      <RestorePackage
        token={search.restaurar}
        preview={restore}
        done={search.restauro === 'feito'}
        refusal={search['restauro-erro']}
      />
    </MyDataDownload>
  )
}

/** On top of every part: her hidden Perfil's notice, and the invite to
 * bring her history right after she claimed a Pessoa. */
function Banner({
  person,
  search,
  hidden,
}: {
  person: string
  search: MyTasteSearch
  hidden: MyTasteData['moderation']['hidden']
}) {
  return (
    <>
      {hidden && <HiddenNotice hidden={hidden} />}
      {search.reivindicada === 1 && (
        <GuestTasteInvite
          href={importsPath(person, true)}
          lead={GUEST_IMPORT.claimedLead}
        />
      )}
    </>
  )
}
