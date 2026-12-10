import { useRef, type RefObject } from 'react'
import type { PairwisePage, PickGroup } from '#/platform/pairwise'
import { buttonVariants } from './session-actions'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { GROUP_PICK } from './group-pick.copy'
import type { PairwiseLink } from './pairwise'
import { FilmCover } from './session-marks'
import { useMarkedAtHydration } from './kit/marked-at-hydration'
import { useHydrated } from './kit/fetch-form'

/** One group, as a compact row (#1099): a checkbox with the group's name,
 * its labels and its three tapes side by side; the titles are for the
 * screen reader, which hears the tapes as the group. The whole card is the
 * checkbox's label, so a tap anywhere on it marks the group; marked, it
 * takes the one chosen look (`ds/chosen.ts`): the velvet outline, 2px, on
 * the light velvet (#1423). Its weight stays, so the card never reflows. */
function GroupCard({
  group,
  checked,
  full,
  onToggle,
}: {
  group: PickGroup
  checked: boolean
  /** The most groups are marked: the others wait. */
  full: boolean
  onToggle: (checked: boolean) => void
}) {
  return (
    <label className="flex min-w-0 cursor-pointer flex-col gap-xs rounded-md border border-line bg-raised p-sm has-checked:border-2 has-checked:border-brand has-checked:bg-brand-tint has-disabled:cursor-default has-disabled:opacity-60">
      <span className="flex items-start gap-xs">
        <input
          type="checkbox"
          name="grupo"
          value={group.id}
          disabled={full && !checked}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-[2px] size-5 shrink-0 accent-brand"
        />
        <span className="text-control-s font-bold text-balance text-fg">
          {group.name}
        </span>
      </span>
      <span className="line-clamp-2 text-caption text-fg-2">
        {group.labels.join(' · ')}
      </span>
      <span className="grid grid-cols-3 gap-2xs" aria-hidden="true">
        {group.films.map((film) => (
          <FilmCover
            key={film.id}
            poster={film.poster}
            title={film.title}
            sizes="(min-width: 560px) 80px, 15vw"
            className="w-full"
          />
        ))}
      </span>
      <span className="sr-only">
        {group.films.map((film) => film.title).join(', ')}
      </span>
    </label>
  )
}

/** Who answers: the Session, its link's key and the Presente. */
function LinkFields({ link }: { link: PairwiseLink }) {
  return (
    <>
      <input type="hidden" name="sessao" value={link.session} />
      <input type="hidden" name="chave" value={link.token} />
      <input type="hidden" name="presente" value={link.person} />
    </>
  )
}

/** The bar held at the foot of the screen (#1099): how many are marked,
 * "Pronto" with them and "Nenhum", so she never scrolls to the end of the
 * groups to send. With the JavaScript, Pronto waits for a group: at
 * "0 de 3" the one thing to do is Nenhum (#1357). Before it, the form
 * posts as it is and the server answers an empty Pronto. */
function GroupPickBar({
  busy,
  picked,
  max,
  waits,
}: {
  busy: boolean
  picked: number
  max: number
  /** Nothing marked yet: Pronto is off. */
  waits: boolean
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-sm border-t border-line bg-raised px-4 pt-sm pb-bar-safe">
      <p
        aria-live="polite"
        className="me-auto text-caption font-bold text-fg tabular-nums"
      >
        {GROUP_PICK.picked(picked, max)}
        <span className="sr-only">{GROUP_PICK.pickedSr}</span>
      </p>
      <button
        type="submit"
        name="acao"
        value="nenhum"
        disabled={busy}
        className={buttonVariants({ variant: 'option' })}
      >
        {GROUP_PICK.none}
      </button>
      <button
        type="submit"
        name="acao"
        value="escolher"
        disabled={busy || waits}
        className={buttonVariants()}
      >
        {GROUP_PICK.send}
      </button>
    </div>
  )
}

/** The groups as cards to mark, the ids in `picked`; `full` once `max`
 * are marked. */
function GroupCards({
  choices,
  boxes,
  picked,
  full,
  onToggle,
}: {
  choices: NonNullable<PairwisePage['groups']>['choices']
  boxes: RefObject<HTMLFieldSetElement | null>
  picked: ReadonlySet<string>
  full: boolean
  onToggle: (id: string, on: boolean) => void
}) {
  return (
    <fieldset ref={boxes} className="flex flex-col gap-md">
      <legend className="sr-only">{GROUP_PICK.legend}</legend>
      <div className="grid max-w-[880px] grid-cols-2 gap-sm min-[560px]:gap-md">
        {choices.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            checked={picked.has(group.id)}
            full={full}
            onToggle={(on) => onToggle(group.id, on)}
          />
        ))}
      </div>
    </fieldset>
  )
}

/** `/participar/perguntas` before the pairs (#415): "Qual destes grupos tem
 * mais a sua cara?", the groups as cards to mark, 1 to `max` of them, as a
 * plain form to `/participar/perguntas/grupos` (with the JavaScript, by
 * `fetch`, and once `max` are marked the others wait). The bar at the
 * foot of the screen sends: "Pronto" the marked groups, "Nenhum" none.
 * Then the pairs, which say the groups were kept. */
export function GroupPickQuestion({
  groups,
  link,
  failed = false,
  back,
  owner = null,
  dona = false,
}: {
  groups: NonNullable<PairwisePage['groups']>
  link: PairwiseLink
  failed?: boolean
  back: string
  owner?: string | null
  /** She is a Dona: no one else decides on her answer (#1214). */
  dona?: boolean
}) {
  // A group marked before the page hydrates counts too (#984).
  const boxes = useRef<HTMLFieldSetElement>(null)
  const { marked: picked, mark } = useMarkedAtHydration(boxes, () => [])
  const { max, choices } = groups
  const live = useHydrated()
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-lg">
      <h1
        id="pergunta"
        className="text-display font-stretch-condensed text-balance"
      >
        {GROUP_PICK.title}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {GROUP_PICK.lead(owner, max, dona)}
      </p>
      {failed && <Alert>{GROUP_PICK.failed(max)}</Alert>}
      <PostForm
        action="/participar/perguntas/grupos"
        label={GROUP_PICK.title}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <LinkFields link={link} />
            <GroupCards
              choices={choices}
              boxes={boxes}
              picked={picked}
              full={picked.size >= max}
              onToggle={mark}
            />
            <GroupPickBar
              busy={busy}
              picked={picked.size}
              max={max}
              waits={live && picked.size === 0}
            />
          </>
        )}
      </PostForm>
      <a href={back} className={buttonVariants({ variant: 'link' })}>
        {GROUP_PICK.back}
      </a>
    </section>
  )
}
