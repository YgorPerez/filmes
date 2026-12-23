import type { Film } from '@filmes/finder/screens'
import { use, useState, type ComponentProps } from 'react'
import type { SharedHouseholdAsk } from '#/content/shared-household'
import { changeTitle } from '#/content/shared-household-actions'
import { Button } from './ds/button'
import { Alert } from './ds/notice'
import { RatingStrip } from './rating-strip'
import { useCasaMarks } from './shared-household-marks'
import { GridRating } from './shared-household-viewer'
import { ProfileShelf } from './shelf-page'

export function CasaGrid(props: ComponentProps<typeof ProfileShelf>) {
  const { chooser, ask } = use(GridRating)
  return chooser && ask ? (
    <RatingGrid key={chooser.person} {...props} chooser={chooser} ask={ask} />
  ) : (
    <ProfileShelf {...props} />
  )
}

function useGridRating(person: string, ask: SharedHouseholdAsk) {
  const [open, select] = useState<Film>()
  const [marks, update] = useState<Record<string, number>>({})
  const [status, change] = useState<'ready' | 'saving' | 'failed'>('ready')
  async function save(value: number) {
    if (!open || status === 'saving') return
    change('saving')
    const page = await changeTitle({
      data: {
        ...ask,
        film: open.id,
        chooser: person,
        action: 'nota:' + value,
      },
    }).catch(() => null)
    if (page?.you?.rating !== value) return change('failed')
    update((current) => ({ ...current, [open.id]: value }))
    change('ready')
    select(undefined)
  }
  function choose(film?: Film) {
    if (status === 'saving') return
    select(film)
    change('ready')
  }
  return { marks, open, status, save, choose }
}

function RatingGrid({
  films,
  href,
  chooser,
  ask,
}: ComponentProps<typeof ProfileShelf> & {
  chooser: { person: string; name: string }
  ask: SharedHouseholdAsk
}) {
  const [rating, toggle] = useState(false)
  const { marks, open, status, save, choose } = useGridRating(
    chooser.person,
    ask,
  )
  const close = () => choose()
  return (
    <>
      <Button
        variant="secondary"
        className="self-start"
        aria-pressed={rating}
        disabled={status === 'saving'}
        onClick={() => {
          close()
          toggle(!rating)
        }}
      >
        {rating ? 'Concluir' : 'Dar notas'} · {chooser.name}
      </Button>
      <ProfileShelf
        films={films.map((f) =>
          marks[f.id] === undefined ? f : { ...f, seen: marks[f.id] },
        )}
        href={href}
        marks={useCasaMarks()}
        rate={rating ? choose : undefined}
      />
      {open && (
        <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-t-lg border border-line bg-raised px-4 pt-3 pb-bar-safe">
          {status === 'failed' && (
            <Alert>Não foi possível confirmar a nota.</Alert>
          )}
          {status === 'saving' && <p role="status">Salvando nota…</p>}
          <RatingStrip
            key={open.id}
            title={`${open.title} · ${chooser.name}`}
            value={open.seen ?? undefined}
            onRate={(value) => void save(value)}
            onClose={close}
          />
        </div>
      )}
    </>
  )
}
