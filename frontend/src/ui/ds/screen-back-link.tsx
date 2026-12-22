import { AppLink } from './button'
import { Icon } from './icons'

export interface ScreenBack {
  href: string
  /** The place it goes back to ("Você"). */
  label: string
}

/** The way back that is a step, not a page (Pedir filme): a button. */
interface StepBack {
  onClick: () => void
  label: string
}

const BACK =
  '-ml-1.5 inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-sm pr-3 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink'

/** The one way back of the site (#2828): 44px tall, the arrow's ink on the
 * text's column (`-ml-1.5` is the empty edge of its box). `PageHeader`,
 * `Screen`, `SessionFrame` and `ImportsFrame` draw it 4px over the title; a
 * screen that draws its own head does the same (`gap-1`). */
export function ScreenBackLink({ back }: { back: ScreenBack | StepBack }) {
  const inside = (
    <>
      <Icon name="back" size={20} />
      {back.label}
    </>
  )
  return 'href' in back ? (
    <AppLink href={back.href} data-back="" className={BACK}>
      {inside}
    </AppLink>
  ) : (
    <button type="button" onClick={back.onClick} className={BACK}>
      {inside}
    </button>
  )
}
