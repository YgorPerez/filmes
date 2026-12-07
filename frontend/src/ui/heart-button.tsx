import { REACTIONS_SEND_PATH } from '#/content/reaction-form'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { PostForm } from './kit/post-form'
import { REACTIONS } from './reactions.copy'

// The Curtida of an item (#602; on the design system in #993): the heart
// and how many. Pressed (`aria-pressed`) once she hearted it, the heart
// filled in the velvet's ink, and pressing it again takes the Curtida
// back. Her own item shows only the count, since no one hearts what is
// hers; nobody logged in sees the count and the way in.

const PILL =
  'inline-flex min-h-11 items-center gap-2 rounded-full border-(length:--border-width-stroke) px-4 font-ui text-control-s tabular-nums'

const PRESSABLE = cx(
  PILL,
  'cursor-pointer border-line-strong bg-raised text-fg transition-[background-color,border-color] duration-(--duration-state) hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-wait aria-pressed:border-brand-ink aria-pressed:bg-brand-tint',
)

const heartLabel = (busy: boolean, hearted: boolean) => {
  if (busy) return REACTIONS.heartBusy
  return hearted ? REACTIONS.hearted : REACTIONS.heart
}

export type HeartState = 'can' | 'own' | 'signed-out'

export function HeartButton({
  target,
  hearts,
  hearted,
  state,
  back,
}: {
  target: string
  hearts: number
  hearted: boolean
  state: HeartState
  /** The page the post comes back to. */
  back: string
}) {
  const count = REACTIONS.hearts(hearts)
  if (state !== 'can')
    return (
      <p className={cx(PILL, 'self-start border-line text-fg-2')}>
        <Icon name="heart" size={18} />
        {count}
      </p>
    )
  return (
    <PostForm action={REACTIONS_SEND_PATH} className="self-start">
      {(busy) => (
        <>
          <input
            type="hidden"
            name="acao"
            value={hearted ? 'descurtir' : 'curtir'}
          />
          <input type="hidden" name="alvo" value={target} />
          <input type="hidden" name="voltar" value={back} />
          <button
            type="submit"
            aria-pressed={hearted}
            disabled={busy}
            className={PRESSABLE}
          >
            <Icon
              name="heart"
              size={18}
              filled={hearted}
              className={hearted ? 'text-brand-ink' : undefined}
            />
            <span>{heartLabel(busy, hearted)}</span>
            <span className="text-fg-2">· {count}</span>
          </button>
        </>
      )}
    </PostForm>
  )
}
