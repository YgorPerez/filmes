import type { AdjustmentPreview } from '@filmes/engine'
import { useContext, useState } from 'react'
import { buttonClass } from './ds/button-class'
import { ADJUSTMENT_PREVIEW as COPY } from './adjustment-preview.copy'
import { AdjustmentPreviewer } from './adjustment-previewer'
import { SkeletonText } from './ds/skeleton'

type Film = AdjustmentPreview['now'][number]
type Level = AdjustmentPreview['level']

const LEVELS: ReadonlySet<unknown> = new Set(['none', 'low', 'normal', 'high'])

type Asked = {
  level: Level
  form: HTMLFormElement
  preview: AdjustmentPreview | 'loading' | null
}

/** A tap on a level of the Ajuste `link`: with a previewer, the preview
 * opens under the levels and "Salvar" posts the form; "Cancelar" puts the
 * saved level back. Tapping the saved level closes it. `labels` name the
 * levels; `shown` is the level the radios mark. */
export function usePreviewedPick(
  link: AdjustmentPreview['link'],
  current: string,
  labels: Readonly<Record<Level, string>>,
) {
  const previewer = useContext(AdjustmentPreviewer)
  const [asked, setAsked] = useState<Asked | null>(null)
  const pick = (form: HTMLFormElement | null) => {
    if (form === null) return
    if (previewer === undefined) return form.requestSubmit()
    const level = new FormData(form).get('nivel')
    if (!LEVELS.has(level) || level === current) return setAsked(null)
    const tapped = level as Level
    setAsked({ level: tapped, form, preview: 'loading' })
    void previewer(link, tapped)
      .catch(() => null)
      .then((preview) =>
        setAsked((a) => (a?.level === tapped ? { ...a, preview } : a)),
      )
  }
  const panel = asked && (
    <AdjustmentPreviewPanel
      preview={asked.preview}
      levelLabel={labels[asked.level]}
      onSave={() => {
        asked.form.requestSubmit()
        setAsked(null)
      }}
      onCancel={() => {
        asked.form.reset()
        setAsked(null)
      }}
    />
  )
  // The level the radios show: React re-sets `defaultChecked` on each
  // render, which moves a radio the Dono did not touch, so it must be the
  // tapped one while the preview is open.
  return { pick, panel, shown: asked?.level ?? current }
}

function FilmList({ title, films }: { title: string; films: Film[] }) {
  return (
    <section className="flex min-w-0 flex-1 basis-[200px] flex-col gap-xs">
      <h4 className="font-display text-label text-ink-2 uppercase">{title}</h4>
      <ol className="flex flex-col text-meta">
        {films.map((film) => (
          <li
            key={film.id}
            className={film.change === null ? 'text-ink-2' : 'text-ink'}
          >
            {film.position}. {film.title}
            {film.year !== null && ` (${film.year})`}
            {film.change !== null && (
              <span className="ml-xs font-display font-bold">
                {' '}
                · {COPY[film.change]}
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The preview under an Ajuste whose level was tapped (#544): her solo top
 * 10 now and with the new level, the films that leave and enter marked,
 * then "Salvar" or "Cancelar". `preview` is `loading` while the engine
 * works and null when it could not answer: saving still works. */
export function AdjustmentPreviewPanel({
  preview,
  levelLabel,
  onSave,
  onCancel,
}: {
  preview: AdjustmentPreview | 'loading' | null
  levelLabel: string
  onSave: () => void
  onCancel: () => void
}) {
  const changed =
    preview !== null &&
    preview !== 'loading' &&
    preview.after.some((film) => film.change !== null)
  return (
    <section
      aria-label={COPY.title}
      className="flex w-full flex-col gap-sm rounded-card border-(length:--border-width-stroke) border-rule p-md"
    >
      {preview === 'loading' && <PreviewSkeleton />}
      {preview === null && <p className="text-meta">{COPY.failed}</p>}
      {preview !== null && preview !== 'loading' && !changed && (
        <p className="text-meta">{COPY.same}</p>
      )}
      {changed && (
        <div className="flex flex-wrap gap-md">
          <FilmList title={COPY.now} films={[...preview.now]} />
          <FilmList title={COPY.after(levelLabel)} films={[...preview.after]} />
        </div>
      )}
      <div className="flex flex-wrap gap-sm">
        <button
          type="button"
          onClick={onSave}
          className={buttonClass({ variant: 'secondary' })}
        >
          {COPY.save}
        </button>
        {/* Salvar outweighs Cancelar (#1239). */}
        <button
          type="button"
          onClick={onCancel}
          className={buttonClass({ variant: 'quiet' })}
        >
          {COPY.cancel}
        </button>
      </div>
    </section>
  )
}

/** While the engine counts (#1237): the two top 10s' shape, the waiting
 * words only for the screen reader. */
function PreviewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-wrap gap-md">
      <p role="status" className="sr-only">
        {COPY.loading}
      </p>
      {[COPY.now, COPY.after('')].map((title) => (
        <div
          key={title}
          aria-hidden="true"
          className="flex min-w-0 flex-1 basis-[200px] flex-col gap-xs"
        >
          <SkeletonText width="30%" className="text-label" />
          {Array.from({ length: 10 }, (_, i) => (
            <SkeletonText
              key={i}
              width={`${60 + ((i * 17) % 30)}%`}
              className="text-meta"
            />
          ))}
        </div>
      ))}
    </div>
  )
}
