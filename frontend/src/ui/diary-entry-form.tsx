import { useId } from 'react'
import type { CurrentRating } from '@filmes/engine'
import { brDay } from '#/content/diary-form'
import { DIARY_SEND_PATH } from '#/content/paths'
import { DIARY } from './diary.copy'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { Option } from './kit/option'
import { PostForm } from './kit/post-form'
import { RatingScale } from './rating-scale'
import { Button } from './ds/button'
import { BusyLabel } from './kit/busy-label'

// The form of one Diário entry (#593): a new one for the film she picked,
// or an edit of hers. The day she watched it, as dd/mm/aaaa (empty is
// today on a new one), or "Não lembro"; the Nota of 1 to 10 or none, which
// on a new entry starts from the Nota she has of the film and says where
// it came from, so the entry never contradicts it unseen (#923); whether she had seen it
// before, the Resenha with its Spoiler mark, and who sees it. It posts to
// `DIARY_SEND_PATH`, which goes back to the page with what it did. An edit
// carries its removal too, folded: opening the fold is the confirm.

/** What an edit starts from: the entry as the engine gives it. */
export type DiaryEntryValues = {
  readonly id: string
  readonly title: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
}

const control = `${FIELD} w-full`

export function DiaryEntryForm({
  film,
  current,
  entry,
  page = 1,
  cancelTo,
}: {
  /** The film of a new entry. */
  film?: { readonly id: string; readonly title: string }
  /** Her Nota of the film of a new entry, and its Fonte (#923). */
  current?: CurrentRating | null
  /** The entry an edit changes. */
  entry?: DiaryEntryValues
  /** The page of her Diário the edit comes back to. */
  page?: number
  /** Where Cancelar goes, on an edit. */
  cancelTo?: string
}) {
  const ids = useId()
  const editing = entry !== undefined
  const title = entry?.title ?? film?.title ?? ''
  const submit = editing
    ? { idle: DIARY.saveEdit, busy: DIARY.savingEdit }
    : { idle: DIARY.save, busy: DIARY.saving }
  return (
    <div className="flex flex-col gap-xl">
      <PostForm
        action={DIARY_SEND_PATH}
        label={editing ? DIARY.editing(title) : DIARY.register(title)}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            {editing ? (
              <>
                <input type="hidden" name="acao" value="editar" />
                <input type="hidden" name="id" value={entry.id} />
              </>
            ) : (
              <>
                <input type="hidden" name="acao" value="registrar" />
                <input type="hidden" name="filme" value={film?.id} />
              </>
            )}
            {page > 1 && <input type="hidden" name="pagina" value={page} />}
            <div className="flex flex-wrap items-end gap-sm">
              <div className="min-w-0 flex-1 basis-[200px]">
                <FieldLabel
                  label={DIARY.watched}
                  hint={editing ? DIARY.watchedKeepHint : DIARY.watchedHint}
                >
                  <input
                    type="text"
                    name="data"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={DIARY.watchedFormat}
                    pattern="\d{1,2}/\d{1,2}/\d{4}"
                    defaultValue={entry?.watched ? brDay(entry.watched) : ''}
                    className={control}
                  />
                </FieldLabel>
              </div>
              <Option
                name="nao-lembro"
                defaultChecked={entry?.watched === null}
              >
                {DIARY.forgot}
              </Option>
            </div>
            <RatingScale
              name="nota"
              formValue={(n) => `${n}/10`}
              defaultValue={entry ? entry.rating : (current?.rating ?? null)}
              none={DIARY.noRating}
              hint={
                !editing && current
                  ? DIARY.currentRating(current.rating, current.source)
                  : undefined
              }
            />
            {/* Every toggle of the form is the same pill (#1239), as wide
                as its words, not the column (#1282). */}
            <div className="self-start">
              <Option name="revisao" defaultChecked={entry?.rewatched}>
                {DIARY.rewatched}
              </Option>
            </div>
            <FieldLabel label={DIARY.writeup} hint={DIARY.writeupHint}>
              <textarea
                name="resenha"
                rows={5}
                maxLength={20_000}
                defaultValue={entry?.writeup ?? ''}
                className={control}
              />
            </FieldLabel>
            <div className="self-start">
              <Option name="spoiler" defaultChecked={entry?.spoiler}>
                {DIARY.spoiler}
              </Option>
            </div>
            <fieldset
              aria-labelledby={`${ids}-who`}
              className="flex flex-wrap gap-xs"
            >
              <legend
                id={`${ids}-who`}
                className="mb-xs font-display text-field-label"
              >
                {DIARY.visibility}
              </legend>
              <Option
                type="radio"
                name="visibilidade"
                value="publica"
                defaultChecked={entry?.visibility !== 'private'}
              >
                {DIARY.public}
              </Option>
              <Option
                type="radio"
                name="visibilidade"
                value="privada"
                defaultChecked={entry?.visibility === 'private'}
              >
                {DIARY.private}
              </Option>
            </fieldset>
            <div className="flex flex-wrap items-center gap-sm">
              <Button
                type="submit"
                // Saving is the form's one velvet, new entry or edit
                // (#1282, One Velvet Rule).
                variant="primary"
                disabled={busy}
              >
                <BusyLabel
                  busy={busy}
                  label={submit.idle}
                  pending={submit.busy}
                />
              </Button>
              {cancelTo && (
                <a
                  href={cancelTo}
                  className="text-link text-ink-2 underline underline-offset-3"
                >
                  {DIARY.cancel}
                </a>
              )}
            </div>
          </>
        )}
      </PostForm>
      {editing && <RemoveEntry id={entry.id} page={page} />}
    </div>
  )
}

/** Apagar, folded: the fold says what goes with the entry, and its button
 * is the one that removes. No JavaScript needed. */
function RemoveEntry({ id, page }: { id: string; page: number }) {
  return (
    <details className="border-t border-dashed border-rule pt-sm">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden">
        {DIARY.remove}
      </summary>
      <PostForm
        action={DIARY_SEND_PATH}
        label={DIARY.remove}
        className="flex flex-col gap-sm pt-sm"
      >
        {(busy) => (
          <>
            <input type="hidden" name="acao" value="apagar" />
            <input type="hidden" name="id" value={id} />
            {page > 1 && <input type="hidden" name="pagina" value={page} />}
            <p className="text-meta text-ink-2">{DIARY.removeWarning}</p>
            <Button
              type="submit"
              variant="secondary"
              className="self-start"
              disabled={busy}
            >
              <BusyLabel
                busy={busy}
                label={DIARY.removeSure}
                pending={DIARY.removing}
              />
            </Button>
          </>
        )}
      </PostForm>
    </details>
  )
}
