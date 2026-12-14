import { field } from '#/content/form-fields'
import { createList } from '#/content/list-mutations'
import { MutationForm } from '#/ui/post-form'
import type { FilmListJson } from '@filmes/engine'
import {
  listEditorPath,
  type ListDone,
  type ListRefusal,
} from '#/content/list-form'
import { TextField } from './ds/field'
import { LinkList } from './ds/link-list'
import { Notice } from './ds/notice'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { Panel } from './ds/panel'
import { FILM_LIST, MY_LISTS_COPY } from './film-list.copy'
import { EmptyState } from './ds/empty-state'
import { Button } from './ds/button'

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
    <Screen title={text.title} lead={text.lead} back={YOU_BACK}>
      {refusal ? (
        <Notice tone="alert">{text.refusals[refusal]}</Notice>
      ) : (
        done && <Notice tone="ok">{text.done[done]}</Notice>
      )}
      <Panel id="nova-lista" title={text.create.title} lead={text.create.lead}>
        <MutationForm
          submit={(_, form) =>
            createList({ data: { title: field(form, 'titulo') ?? '' } })
          }
          className="flex flex-wrap items-end gap-2"
        >
          <div className="min-w-0 flex-1 basis-[220px]">
            <TextField
              label={text.create.label}
              name="titulo"
              required
              maxLength={100}
              autoComplete="off"
            />
          </div>
          <Button type="submit">{text.create.submit}</Button>
        </MutationForm>
      </Panel>
      <Lists lists={lists} />
    </Screen>
  )
}

function Lists({ lists }: { lists: readonly FilmListJson[] | null }) {
  const text = MY_LISTS_COPY
  return lists === null ? (
    <Notice tone="alert">{text.unavailable}</Notice>
  ) : lists.length === 0 ? (
    <EmptyState icon="list" title={text.empty}>
      {text.emptyHint}
    </EmptyState>
  ) : (
    <LinkList
      items={lists.map((list) => ({
        href: listEditorPath(list.id),
        label: list.title,
        hint: [
          FILM_LIST.films(list.items.length),
          list.ranked && FILM_LIST.ranked,
          list.visibility === 'private' && FILM_LIST.private,
        ]
          .filter(Boolean)
          .join(', '),
      }))}
    />
  )
}
