import { REACTIONS_SEND_PATH } from '#/content/reaction-form'
import { Icon } from './kit/icon'
import { PostForm } from './kit/post-form'
import { REACTIONS } from './reactions.copy'

// The Curtida of an item (#602): the heart and how many. Pressed
// (`aria-pressed`) once she hearted it, and pressing it again takes the
// Curtida back. Her own item shows only the count, since no one hearts
// what is hers; nobody logged in sees the count and the way in.

const PILL =
  'inline-flex min-h-touch items-center gap-sm rounded-full border border-rule px-lg text-meta tabular-nums'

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
      <p className={`${PILL} self-start text-ink-2`}>
        <Icon name="heart" className="size-[18px]" />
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
            className={`${PILL} cursor-pointer hover:border-ink aria-pressed:border-ink aria-pressed:bg-surface-2 aria-pressed:font-semibold disabled:cursor-wait`}
          >
            <Icon
              name="heart"
              className={`size-[18px] ${hearted ? 'fill-current' : ''}`}
            />
            <span>
              {busy
                ? REACTIONS.heartBusy
                : hearted
                  ? REACTIONS.hearted
                  : REACTIONS.heart}
            </span>
            <span className="text-ink-2">· {count}</span>
          </button>
        </>
      )}
    </PostForm>
  )
}
