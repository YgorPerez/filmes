import type { FilmPageWatch } from '@filmes/engine'
import { brDay } from '#/content/watch-day'
import { WATCH_TEXT_MAX } from '#/content/film-action'
import { buttonClass } from './ds/button-class'
import { TextArea, TextField } from './ds/field'
import { BusyLabel } from './ds/busy-label'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { filmActionSubmit } from '#/content/catalog-mutations'
import { FILM_WATCH } from './social-labels'

// The watch of her Nota (#1742, map #1740): a Nota given on the page is a
// watch of today in her Histórico; under the scale she says another day
// (dd/mm/aaaa, as the Diário asks it, never the browser's date field) or
// "Não lembro", "Já tinha visto antes" for a first watch here of a film
// she had seen, what she thought with its spoiler mark, and "Só eu". The
// form posts `acao=vez` with the Nota's fato_id, which the edit keeps.
// Only a Nota of her file has it: an import's watch is not hers to edit.

export function FilmWatchForm({
  action,
  id,
  watch,
}: {
  /** Where the film page's forms post. */
  action: string
  /** Her Nota's fato_id. */
  id: string
  watch: FilmPageWatch
}) {
  return (
    <ValidatedForm
      submit={filmActionSubmit}
      action={action}
      label={FILM_WATCH.title}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <h3 className="text-title-s">{FILM_WATCH.title}</h3>
          <input type="hidden" name="acao" value="vez" />
          <input type="hidden" name="id" value={id} />
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-[200px]">
              <TextField
                name="dia"
                label={FILM_WATCH.day}
                hint={FILM_WATCH.dayHint}
                inputMode="numeric"
                autoComplete="off"
                placeholder={FILM_WATCH.dayFormat}
                pattern="\d{1,2}/\d{1,2}/\d{4}"
                defaultValue={watch.watched ? brDay(watch.watched) : ''}
              />
            </div>
            <Option name="nao-lembro" defaultChecked={watch.watched === null}>
              {FILM_WATCH.forgot}
            </Option>
          </div>
          <div className="self-start">
            <Option name="revisto" defaultChecked={watch.rewatch}>
              {FILM_WATCH.rewatch}
            </Option>
          </div>
          <TextArea
            name="achou"
            rows={3}
            maxLength={WATCH_TEXT_MAX}
            label={FILM_WATCH.text}
            hint={FILM_WATCH.textHint}
            defaultValue={watch.text ?? ''}
          />
          <div className="flex flex-wrap gap-2">
            <Option name="spoiler" defaultChecked={watch.spoiler}>
              {FILM_WATCH.spoiler}
            </Option>
            <Option name="so-eu" defaultChecked={watch.private}>
              {FILM_WATCH.onlyMe}
            </Option>
          </div>
          <p className="text-caption text-fg-2">{FILM_WATCH.onlyMeHint}</p>
          <div>
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'secondary' })}
            >
              <BusyLabel
                busy={busy}
                label={FILM_WATCH.save}
                pending={FILM_WATCH.saving}
              />
            </button>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}
