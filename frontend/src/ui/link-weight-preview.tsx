import { Button } from './ds/button'
import type { LinkWeightPreview } from '@filmes/engine'
import { createContext, useContext, useRef, useState } from 'react'
import { SkeletonText } from './ds/skeleton'

/** Asks the engine for the preview of one elo at one weight; null when it
 * cannot answer. */
export type PreviewLinkWeight = (
  link: string,
  weight: number,
) => Promise<LinkWeightPreview | null>

/** The page's way to ask for a preview of an elo weight (#544, #1300);
 * without one (before the JavaScript, a story), a changed step waits for
 * Salvar like any other. */
export const LinkWeightPreviewer = createContext<PreviewLinkWeight | undefined>(
  undefined,
)

// The preview of an elo weight on Como o app escolhe (#544, #1300).
const LINK_WEIGHT_PREVIEW = {
  title: 'O que muda no top 10',
  loading: 'Vendo o que muda…',
  failed: 'Não deu para ver o que muda. Dá para salvar assim mesmo.',
  same: 'O top 10 continua igual.',
  now: 'Agora',
  after: (step: string) => `Com ${step}`,
  in: 'entra',
  out: 'sai',
  save: 'Salvar',
  cancel: 'Cancelar',
}

type Film = LinkWeightPreview['now'][number]

type Asked = {
  weight: number
  label: string
  preview: LinkWeightPreview | 'loading' | null
}

/** A change of the elo `link`'s step: with a previewer, the preview opens
 * under the list and "Salvar" posts the form; "Cancelar" puts the saved
 * step back. Choosing the saved step closes it. */
export function usePreviewedWeight(link: string, saved: string) {
  const previewer = useContext(LinkWeightPreviewer)
  const [asked, setAsked] = useState<Asked | null>(null)
  // The list being previewed: a DOM node, so a ref, not state.
  const selectRef = useRef<HTMLSelectElement | null>(null)
  const onChange = (select: HTMLSelectElement) => {
    if (previewer === undefined) return
    const weight = Number(select.value)
    if (select.value === saved || !Number.isFinite(weight))
      return setAsked(null)
    const label = select.selectedOptions[0]?.textContent ?? select.value
    selectRef.current = select
    setAsked({ weight, label, preview: 'loading' })
    void previewer(link, weight)
      .catch(() => null)
      .then((preview) =>
        setAsked((a) => (a?.weight === weight ? { ...a, preview } : a)),
      )
  }
  const panel = asked && (
    <LinkWeightPreviewPanel
      preview={asked.preview}
      stepLabel={asked.label}
      onSave={() => {
        selectRef.current?.form?.requestSubmit()
        setAsked(null)
      }}
      onCancel={() => {
        if (selectRef.current) selectRef.current.value = saved
        setAsked(null)
      }}
    />
  )
  return { onChange, panel }
}

function FilmList({ title, films }: { title: string; films: Film[] }) {
  return (
    <section className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1.5">
      <h4 className="text-overline text-fg-2 uppercase">{title}</h4>
      <ol className="flex flex-col text-caption">
        {films.map((film) => (
          <li
            key={film.id}
            className={film.change === null ? 'text-fg-2' : 'text-fg'}
          >
            {film.position}. {film.title}
            {film.year !== null && ` (${film.year})`}
            {film.change !== null && (
              <span className="ml-1.5 font-bold">
                {' '}
                · {LINK_WEIGHT_PREVIEW[film.change]}
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The preview under an elo whose step changed (#544, #1300): her solo top
 * 10 now and with the new weight, the films that leave and enter marked,
 * then "Salvar" or "Cancelar". `preview` is `loading` while the engine
 * works and null when it could not answer: saving still works. */
function LinkWeightPreviewPanel({
  preview,
  stepLabel,
  onSave,
  onCancel,
}: {
  preview: LinkWeightPreview | 'loading' | null
  stepLabel: string
  onSave: () => void
  onCancel: () => void
}) {
  const changed =
    preview !== null &&
    preview !== 'loading' &&
    preview.after.some((film) => film.change !== null)
  return (
    <section
      aria-label={LINK_WEIGHT_PREVIEW.title}
      className="flex w-full flex-col gap-2 rounded-md border-(length:--border-width-stroke) border-line p-2.5"
    >
      {preview === 'loading' && <PreviewSkeleton />}
      {preview === null && (
        <p className="text-caption">{LINK_WEIGHT_PREVIEW.failed}</p>
      )}
      {preview !== null && preview !== 'loading' && !changed && (
        <p className="text-caption">{LINK_WEIGHT_PREVIEW.same}</p>
      )}
      {changed && (
        <div className="flex flex-wrap gap-2.5">
          <FilmList title={LINK_WEIGHT_PREVIEW.now} films={[...preview.now]} />
          <FilmList
            title={LINK_WEIGHT_PREVIEW.after(stepLabel)}
            films={[...preview.after]}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onSave} variant="secondary">
          {LINK_WEIGHT_PREVIEW.save}
        </Button>
        {/* Salvar outweighs Cancelar (#1239). */}
        <Button type="button" onClick={onCancel} variant="quiet">
          {LINK_WEIGHT_PREVIEW.cancel}
        </Button>
      </div>
    </section>
  )
}

/** While the engine counts (#1237): the two top 10s' shape, the waiting
 * words only for the screen reader. */
function PreviewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-wrap gap-2.5">
      <p role="status" className="sr-only">
        {LINK_WEIGHT_PREVIEW.loading}
      </p>
      {[LINK_WEIGHT_PREVIEW.now, LINK_WEIGHT_PREVIEW.after('')].map((title) => (
        <div
          key={title}
          aria-hidden="true"
          className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1.5"
        >
          <SkeletonText width="30%" className="text-overline" />
          {Array.from({ length: 10 }, (_, i) => (
            <SkeletonText
              key={i}
              width={`${60 + ((i * 17) % 30)}%`}
              className="text-caption"
            />
          ))}
        </div>
      ))}
    </div>
  )
}
