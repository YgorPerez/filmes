import { useContext, useState, type ReactNode } from 'react'
import {
  householdListPath,
  LINK_LIST_PATH,
} from '#/content/household-list-form'
import type { WantedList } from '#/platform/household-list'
import { WANTED_COPY } from './household-list.copy'
import { CardWanted, SheetWanted, type ListLink } from './household-list-wanted'
import { buttonVariants } from './kit/button-variants'
import { Icon } from './kit/icon'
import { MarkText, PRESSED_PILL } from './kit/option'
import { PostAnswers, PostForm } from './kit/post-form'

// "Queremos ver" (#502): a pill per Casa that puts the film on its Lista da
// Casa or takes it off, pressed while the film is on it. On a Cartaz card
// for the Dono (the Session's Casa, else each of hers), and on the Link da
// Sessão's film sheet for a Presente of the Session's Casa. A plain POST
// that comes back to `back` before the JavaScript; with it, the page stays
// where it is and the pill flips once the server took it. A failure goes
// to the Casa's page, which says so.

function Pill({
  list,
  film,
  back,
  link,
  one,
}: {
  list: WantedList
  film: string
  back: string
  link?: ListLink
  one: boolean
}) {
  const [on, setOn] = useState(() => list.films.includes(film))
  const label = WANTED_COPY.toggleLabel(list.name, on)
  return (
    <PostAnswers
      onAnswer={(to) => {
        if (to.includes('lista=falha')) return false
        setOn(!on)
        return true
      }}
    >
      <PostForm
        action={link ? LINK_LIST_PATH : householdListPath(list.household)}
        label={label}
      >
        {(busy) => (
          <>
            <input type="hidden" name="acao" value={on ? 'tirar' : 'por'} />
            <input type="hidden" name="filme" value={film} />
            <input type="hidden" name="volta" value={back} />
            {link && (
              <>
                <input type="hidden" name="sessao" value={link.session} />
                <input type="hidden" name="chave" value={link.token} />
                <input type="hidden" name="presente" value={link.person} />
              </>
            )}
            <button
              type="submit"
              disabled={busy}
              aria-pressed={on}
              aria-label={label}
              className={buttonVariants({
                variant: 'option',
                className: `gap-sm ${PRESSED_PILL}`,
              })}
            >
              {on && <Icon name="check" className="size-4 shrink-0" />}
              <MarkText>{WANTED_COPY.toggle(list.name, one)}</MarkText>
            </button>
          </>
        )}
      </PostForm>
    </PostAnswers>
  )
}

/** The pills of `lists` for `film`; nothing without a list. */
export function WantedToggle({
  lists,
  film,
  back,
  link,
  className,
}: {
  lists: readonly WantedList[]
  film: string
  /** The page to come back to before the JavaScript. */
  back: string
  link?: ListLink
  className?: string
}): ReactNode {
  if (lists.length === 0) return null
  return (
    <div className={`flex flex-wrap gap-sm ${className ?? ''}`}>
      {lists.map((list) => (
        <Pill
          key={list.household}
          list={list}
          film={film}
          back={back}
          link={link}
          one={lists.length === 1}
        />
      ))}
    </div>
  )
}

/** A Cartaz card's "Queremos ver", when its page gave lists. */
export function CardWantedToggle({ film }: { film: string }): ReactNode {
  const wanted = useContext(CardWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={wanted.lists}
      film={film}
      back={wanted.back}
      className="col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2"
    />
  )
}

/** The film sheet's "Queremos ver", when its page gave a list. */
export function SheetWantedToggle({ film }: { film: string }): ReactNode {
  const wanted = useContext(SheetWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={[wanted.list]}
      film={film}
      back={wanted.back}
      link={wanted.link}
      className="justify-center"
    />
  )
}
