import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { PairwisePage, PickGroup } from '#/platform/pairwise'
import { buttonVariants } from './session-actions'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { GROUP_PICK } from './group-pick.copy'
import type { PairwiseLink } from './pairwise'
import { FilmCover } from './session-marks'

/** One group: a checkbox with the group's name, its labels and its three
 * tapes, each over its title. The whole card is the checkbox's label, so a
 * tap anywhere on it marks the group; marked, it takes the 2px `ink`
 * outline on `sunken`, as an Opção (DESIGN.md). */
function GroupCard({
  group,
  full,
  onToggle,
}: {
  group: PickGroup
  /** The most groups are marked: the others wait. */
  full: boolean
  onToggle: (checked: boolean) => void
}) {
  const [checked, setChecked] = useState(false)
  // A tap while the page hydrates checks the box before React listens:
  // the box stays checked, so it counts once the page can (#1054).
  const box = useRef<HTMLInputElement>(null)
  const hydrated = useEffectEvent(() => {
    if (!box.current?.checked) return
    setChecked(true)
    onToggle(true)
  })
  useEffect(() => hydrated(), [])
  return (
    <label className="flex cursor-pointer flex-col gap-sm rounded-md border border-line bg-raised p-md has-checked:border-2 has-checked:border-fg has-checked:bg-sunken has-disabled:cursor-default has-disabled:opacity-60">
      <span className="flex items-center gap-sm">
        <input
          ref={box}
          type="checkbox"
          name="grupo"
          value={group.id}
          disabled={full && !checked}
          onChange={(e) => {
            setChecked(e.target.checked)
            onToggle(e.target.checked)
          }}
          className="size-5 shrink-0 accent-brand"
        />
        <span className="text-control-m font-bold text-fg">{group.name}</span>
      </span>
      <span className="text-caption text-fg-2">{group.labels.join(' · ')}</span>
      <span className="grid max-w-[312px] grid-cols-3 gap-sm">
        {group.films.map((film) => (
          <span key={film.id} className="flex min-w-0 flex-col gap-2xs">
            <FilmCover
              poster={film.poster}
              title={film.title}
              sizes="100px"
              small
              className="w-full"
            />
            <span className="text-control-s text-balance text-fg-2">
              {film.title}
            </span>
          </span>
        ))}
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

/** "Pronto" sends the marked groups; "Nenhum tem a minha cara", none. */
function GroupPickActions({ busy }: { busy: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <button
        type="submit"
        name="acao"
        value="escolher"
        disabled={busy}
        className={buttonVariants()}
      >
        {GROUP_PICK.send}
      </button>
      <button
        type="submit"
        name="acao"
        value="nenhum"
        disabled={busy}
        className={buttonVariants({ variant: 'option' })}
      >
        {GROUP_PICK.none}
      </button>
    </div>
  )
}

/** The groups as cards to mark; `full` once `max` are marked. */
function GroupCards({
  choices,
  full,
  onToggle,
}: {
  choices: NonNullable<PairwisePage['groups']>['choices']
  full: boolean
  onToggle: (on: boolean) => void
}) {
  return (
    <fieldset className="flex flex-col gap-md">
      <legend className="sr-only">{GROUP_PICK.legend}</legend>
      <div className="grid max-w-[880px] gap-md min-[560px]:grid-cols-2">
        {choices.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            full={full}
            onToggle={onToggle}
          />
        ))}
      </div>
    </fieldset>
  )
}

/** `/participar/perguntas` before the pairs (#415): "Qual destes grupos tem
 * mais a sua cara?", the groups as cards to mark, 1 to `max` of them, as a
 * plain form to `/participar/perguntas/grupos` (with the JavaScript, by
 * `fetch`, and once `max` are marked the others wait). "Pronto" sends the
 * marked groups; "Nenhum tem a minha cara" sends none. Then the pairs. */
export function GroupPickQuestion({
  groups,
  link,
  failed = false,
  back,
  owner = null,
}: {
  groups: NonNullable<PairwisePage['groups']>
  link: PairwiseLink
  failed?: boolean
  back: string
  owner?: string | null
}) {
  const [picked, setPicked] = useState(0)
  const { max, choices } = groups
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-lg">
      <h1
        id="pergunta"
        className="text-display font-stretch-condensed text-balance"
      >
        {GROUP_PICK.title}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {GROUP_PICK.lead(owner, max)}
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
              full={picked >= max}
              onToggle={(on) => setPicked((n) => n + (on ? 1 : -1))}
            />
            <p
              aria-live="polite"
              className="text-caption font-bold text-fg tabular-nums"
            >
              {GROUP_PICK.picked(picked, max)}
            </p>
            <GroupPickActions busy={busy} />
          </>
        )}
      </PostForm>
      <a href={back} className={buttonVariants({ variant: 'link' })}>
        {GROUP_PICK.back}
      </a>
    </section>
  )
}
