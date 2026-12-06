import type { FilmListJson } from '@filmes/engine'
import {
  LIST_ACTIONS,
  listEditorPath,
  type ListDone,
  type ListRefusal,
} from '#/content/list-form'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PageHead } from './kit/page-head'
import { Slip } from './kit/slip'
import { Alert, Notice } from './kit/status'
import { MY_LISTS_COPY } from './film-list.copy'
import { ListShelf } from './film-list'
import { Button } from './shadcn/button'

// `/listas` (#596): her Listas, each a link to its editor, and "Nova
// lista", a plain form with the title that opens the new one, private, in
// the editor. `lists` is null when the engine cannot run here.

export function MyListsScreen({
  lists,
  done,
  refusal,
}: {
  lists: readonly FilmListJson[] | null
  done?: ListDone
  refusal?: ListRefusal
}) {
  const text = MY_LISTS_COPY
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <PageHead title={text.title} lead={text.lead} />
      {refusal ? (
        <Alert>{text.refusals[refusal]}</Alert>
      ) : (
        done && <Notice>{text.done[done]}</Notice>
      )}
      <Slip id="nova-lista" title={text.create.title} lead={text.create.lead}>
        <form
          method="post"
          action={LIST_ACTIONS.create}
          className="flex flex-wrap items-end gap-sm"
        >
          <div className="min-w-0 flex-1 basis-[220px]">
            <FieldLabel label={text.create.label}>
              <input
                name="titulo"
                required
                maxLength={100}
                autoComplete="off"
                className={`${FIELD} w-full`}
              />
            </FieldLabel>
          </div>
          <Button type="submit">{text.create.submit}</Button>
        </form>
      </Slip>
      {lists === null ? (
        <Alert>{text.unavailable}</Alert>
      ) : (
        <ListShelf
          lists={lists}
          empty={text.empty}
          href={(list) => listEditorPath(list.id)}
        />
      )}
    </main>
  )
}
