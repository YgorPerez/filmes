import { sessionDeletionSubmit } from '#/content/session-mutations'
import { MutationForm } from '#/ui/post-form'
import { useId, useRef } from 'react'
import { buttonVariants } from './session-actions'
import { useMutationSubmit, useHydrated } from './mutation-submit'
import { Icon } from './ds/icons'
import { cx } from './ds/cx'
import { COMPACT_MENU_ROW as MENU_ROW } from './ds/menu-row'
import { PostFailed } from './ds/status'

type SessionDeleteProps = {
  action: string
  hasFacts: boolean
}

/** `action`, where the form posts (`sessionDeletePath`). */
export function SessionDelete({ action, hasFacts }: SessionDeleteProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const description = useId()
  const { onSubmit, busy, failed } = useMutationSubmit()
  // The dialog opens only with the JavaScript: until the page hydrates the
  // button waits disabled, or a tap would be lost (#984).
  const live = useHydrated()
  return (
    <>
      <button
        type="button"
        // Destructive: danger's red, last in the menu (#934).
        className={cx(
          MENU_ROW,
          'text-error disabled:cursor-default disabled:opacity-60',
        )}
        onClick={() => dialog.current?.showModal()}
        disabled={!live}
      >
        {/* The bin of every Excluir (#1231), not a ×, which closes (#1298). */}
        <Icon name="trash" size={20} className="shrink-0" />
        Excluir
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        aria-describedby={description}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[460px] rounded-md border border-line bg-raised p-xl text-fg backdrop:bg-black/50"
      >
        <MutationForm
          submit={sessionDeletionSubmit}
          action={action}
          onSubmit={onSubmit}
          className="flex flex-col gap-lg"
        >
          <h2 id={heading} className="text-title-m">
            Excluir Sessão?
          </h2>
          <p id={description} className="text-fg-2">
            A Sessão sai da lista, da Satisfação e do Histórico de apostas. O
            link para de aceitar respostas, e as respostas par a par que
            esperavam decisão saem. O que já foi para o Trakt fica lá.
          </p>
          {hasFacts && <FactsChoice />}
          <p className="text-caption text-fg-2">O app não desfaz a exclusão.</p>
          <PostFailed failed={failed} />
          <DeleteActions
            busy={busy !== null}
            onCancel={() => dialog.current?.close()}
          />
        </MutationForm>
      </dialog>
    </>
  )
}

/** What happens to the Fatos the Sessão recorded, asked only when it has
 * some. */
function FactsChoice() {
  return (
    <fieldset className="flex flex-col gap-sm">
      <legend className="mb-xs font-semibold">
        O que fazer com os Fatos da Sessão?
      </legend>
      <label className="flex items-start gap-sm">
        <input type="radio" name="modo" value="keep_taste" required />
        <span>
          Manter o gosto. As Notas, os Já vistos e os Declarados continuam
          valendo.
        </span>
      </label>
      <label className="flex items-start gap-sm">
        <input type="radio" name="modo" value="erase" required />
        <span>Apagar tudo, com os Fatos da Sessão.</span>
      </label>
    </fieldset>
  )
}

/** Cancel, which only closes the dialog, and the delete itself; both off
 * while the post runs. */
function DeleteActions({
  busy,
  onCancel,
}: {
  busy: boolean
  onCancel: () => void
}) {
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      <button
        type="button"
        className={buttonVariants({ variant: 'option' })}
        onClick={onCancel}
        disabled={busy}
      >
        Cancelar
      </button>
      <button
        type="submit"
        className={buttonVariants({ variant: 'commit' })}
        disabled={busy}
      >
        Excluir Sessão
      </button>
    </div>
  )
}
