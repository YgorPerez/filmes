import {
  FIRE_TV,
  FIRE_TV_ANSWERS,
  inTesting,
  TV_CHOICES,
  TV_GUIDE,
  TV_GUIDE_PATH,
  tvChoice,
  tvGuide,
  tvGuidePath,
  type TvChoice,
  type TvKind,
  type TvStep,
} from '@filmes/finder/tv-guide'
import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import { householdTechnicalPath } from '@filmes/finder/household-page'
import { ABOUT_BACK } from './dates'
import { Badge } from './shadcn/badge'
import { LinkList } from './ds/link-list'
import { FRAME } from './ds/page-title'
import type { ScreenBack } from './ds/screen-back'
import { TextColumn } from './legal-page'
import { OutsideShell } from './outside-shell'
import { AppShell, type ShellOwner } from './shell'

// `/na-tv` (#4021, spec #4020): she picks her TV and sees only the path that
// works on it. The kinds and the words are `packages/finder/tv-guide.ts`'s.

const rows = (choices: typeof FIRE_TV_ANSWERS) =>
  choices.map(({ choice, label, hint }) => ({
    href: tvGuidePath(choice),
    label,
    hint,
  }))

const OTHER_TV: ScreenBack = { href: tvGuidePath(), label: 'Outra escolha' }
const FIRE_TV_BACK: ScreenBack = {
  href: tvGuidePath('fire-tv'),
  label: 'Fire TV',
}

function Steps({ steps }: { steps: readonly TvStep[] }) {
  return (
    <ol className="flex max-w-[60ch] flex-col gap-4">
      {steps.map(({ text, typed }, index) => (
        <li key={text} className="flex gap-3">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sunken text-title-s"
          >
            {index + 1}
          </span>
          <div className="flex min-w-0 flex-col gap-2 pt-1">
            <p className="text-body-m text-pretty">{text}</p>
            {typed && (
              <p className="self-start rounded-sm border border-line bg-raised px-3 py-2 text-title-m break-words select-all">
                {typed}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

function Sticks({ title, names }: { title: string; names: readonly string[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-title-m">{title}</h2>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body-m">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </section>
  )
}

/** A Casa its Dono may ask the Chave do Finder for (#4022). */
type Asking = { household: string; name: string }

/** Where she asks for the key the TV page plays through. */
function KeyRequests({ casas }: { casas: readonly Asking[] }) {
  if (casas.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <p className="max-w-[60ch] text-body-m">{TV_GUIDE.keyLead}</p>
      <LinkList
        items={casas.map(({ household, name }) => ({
          href: householdTechnicalPath(household, 'debrid'),
          label: TV_GUIDE.keyRequest(name),
        }))}
      />
    </div>
  )
}

/** The kinds whose own path is the TV page. */
const ON_TV_PAGE: ReadonlySet<TvKind> = new Set<TvKind>([
  'vega-os',
  'samsung-lg',
])

function KindPath({
  kind,
  mayAsk,
  proven,
}: {
  kind: TvKind
  mayAsk: readonly Asking[]
  proven: readonly TestedTvKind[]
}) {
  const { title, lead, steps, notes, fallback, sticks } = tvGuide(kind)
  const fireTv = kind === 'fire-os' || kind === 'vega-os'
  const testing = inTesting(kind, proven)
  return (
    <TextColumn
      title={title}
      lead={lead}
      back={fireTv ? FIRE_TV_BACK : OTHER_TV}
      aside={testing && <Badge>{TV_GUIDE.testing}</Badge>}
    >
      {testing && (
        <p className="max-w-[60ch] text-body-m text-pretty">
          {TV_GUIDE.testingLead}
        </p>
      )}
      {steps.length > 0 && (
        <section aria-label={TV_GUIDE.steps}>
          <Steps steps={steps} />
        </section>
      )}
      {ON_TV_PAGE.has(kind) && <KeyRequests casas={mayAsk} />}
      {sticks && (
        <>
          <Sticks title={TV_GUIDE.work} names={sticks.work} />
          <Sticks title={TV_GUIDE.avoid} names={sticks.avoid} />
        </>
      )}
      {notes.map((note) => (
        <p key={note} className="max-w-[60ch] text-body-m text-fg-2">
          {note}
        </p>
      ))}
      {fallback && (
        <section
          aria-labelledby="nao-instalou"
          className="flex flex-col gap-4 border-t border-line pt-6"
        >
          <div className="flex flex-col gap-1">
            <h2 id="nao-instalou" className="text-title-m">
              {fallback.title}
            </h2>
            <p className="text-body-m text-fg-2">{fallback.lead}</p>
          </div>
          <Steps steps={fallback.steps} />
          <KeyRequests casas={mayAsk} />
        </section>
      )}
    </TextColumn>
  )
}

/** The guide at one choice; the question, with none. */
function TvGuideView({
  choice,
  back,
  mayAsk = [],
  proven = [],
}: {
  choice?: TvChoice
  /** The kinds a title was watched whole on (#4028). */
  proven?: readonly TestedTvKind[]
  mayAsk?: readonly Asking[]
  /** Where the first question goes back to. */
  back?: ScreenBack
}) {
  if (!choice)
    return (
      <TextColumn title={TV_GUIDE.title} lead={TV_GUIDE.lead} back={back}>
        <LinkList items={rows(TV_CHOICES)} />
      </TextColumn>
    )
  if (choice === 'fire-tv')
    return (
      <TextColumn title={FIRE_TV.title} lead={FIRE_TV.lead} back={OTHER_TV}>
        <LinkList items={rows(FIRE_TV_ANSWERS)} />
      </TextColumn>
    )
  return <KindPath kind={choice} mayAsk={mayAsk} proven={proven} />
}

/** The page: a Dono's in the app shell, anyone else's under the bar with the
 * Finder mark. */
export function TvGuidePage({
  owner,
  address,
  mayAsk,
  proven,
}: {
  owner: ShellOwner | null | undefined
  address?: string
  proven?: readonly TestedTvKind[]
  /** The Casas she may ask the Chave do Finder for; none signed out. */
  mayAsk?: readonly Asking[]
}) {
  const choice = tvChoice(address)
  if (!owner)
    return (
      <OutsideShell column={FRAME}>
        <TvGuideView choice={choice} proven={proven} />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path={TV_GUIDE_PATH} alert={null}>
      <TvGuideView
        choice={choice}
        back={ABOUT_BACK}
        mayAsk={mayAsk}
        proven={proven}
      />
    </AppShell>
  )
}
