import { useState } from 'react'
import { Button } from './button'
import { EmptyState } from './notice'
import { TextField } from './field'
import { FilterBand } from './filter-sheet'
import { FilterSheet } from './filter-sheet-panel'
import { activeCount, EMPTY_FILTERS, type FilterState } from './filter-state'
import { cardLabel } from '@filmes/finder/title-card'
import { CARD_LINK, FinderCard, FinderCardSkeleton } from './finder-card'
import { filterSample, SAMPLE_GROUPS, sampleLabel } from './theme-decorators'
import { Segmented } from './segmented'
import { SkeletonText } from './skeleton'
import { TabBar, type Tab } from './tab-bar'
import { Toast, ToastRegion } from './toast'

// The design system at work (#986): a sketch of Explorar at 390px, for the owner's approval before any screen ticket
// starts. The search, Filmes · Séries, the band of active filters, the grid of poster cards (or their skeletons, or
// the empty state), the full-screen filter sheet with its live count, a toast with Desfazer, and the five tabs. Its
// data is the sample films; it is not a screen of the app.

const HREFS: Record<Tab, string> = {
  today: '#hoje',
  explore: '#explorar',
  sessions: '#sessoes',
  friends: '#amigos',
  you: '#voce',
}

export function ExplorePreview({
  loading = false,
  initialFilters = EMPTY_FILTERS,
  initialSheet = false,
}: {
  /** Show the grid's skeletons, as while the first page loads. */
  loading?: boolean
  initialFilters?: FilterState
  initialSheet?: boolean
}) {
  const [filters, setFilters] = useState(initialFilters)
  // The sheet works on a draft: closing it without "Ver" keeps the band.
  const [draft, setDraft] = useState(initialFilters)
  const [sheet, setSheet] = useState(initialSheet)
  const [kind, setKind] = useState<'film' | 'show'>('film')
  const [undo, setUndo] = useState<FilterState | null>(null)
  const films = filterSample(filters)
  const open = () => {
    setDraft(filters)
    setSheet(true)
  }
  const change = (next: FilterState) => {
    if (activeCount(next) < activeCount(filters)) setUndo(filters)
    setFilters(next)
  }
  return (
    <div className="min-h-dvh bg-canvas pb-tab-room font-ui text-fg min-[900px]:pb-8">
      <TabBar current="explore" hrefs={HREFS} />
      <main className="mx-auto max-w-[1040px] px-4 pt-4 min-[900px]:px-6">
        <h1 className="text-title-l font-stretch-condensed">Explorar</h1>
        <div className="mt-3 grid gap-3">
          <TextField
            label="Buscar"
            hideLabel
            icon="search"
            type="search"
            placeholder="Filme, pessoa ou tag"
          />
          <Segmented
            label="Tipo"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'film', label: 'Filmes' },
              { value: 'show', label: 'Séries' },
            ]}
          />
        </div>
        <div className="sticky top-0 z-[5] -mx-4 bg-canvas px-4 min-[900px]:top-16">
          <FilterBand
            filters={filters}
            labelOf={sampleLabel}
            onChange={change}
            onOpen={open}
          />
        </div>
        <PreviewResults
          loading={loading}
          films={films}
          onClear={() => change(EMPTY_FILTERS)}
        />
      </main>
      <FilterSheet
        open={sheet}
        onClose={() => setSheet(false)}
        groups={SAMPLE_GROUPS}
        filters={draft}
        onChange={setDraft}
        resultCount={filterSample(draft).length}
        onApply={() => {
          change(draft)
          setSheet(false)
        }}
      />
      <ToastRegion>
        {undo && (
          <Toast
            message="Filtro tirado."
            action="Desfazer"
            onAction={() => {
              setFilters(undo)
              setUndo(null)
            }}
            onClose={() => setUndo(null)}
          />
        )}
      </ToastRegion>
    </div>
  )
}

/** The count, then the grid: its skeletons, the empty state or the cards. */
function PreviewResults({
  loading,
  films,
  onClear,
}: {
  loading: boolean
  films: ReturnType<typeof filterSample>
  onClear: () => void
}) {
  return (
    <>
      <p className="mt-1 mb-3 text-caption text-fg-2" aria-live="polite">
        {loading ? (
          <>
            <span className="sr-only">Carregando filmes</span>
            <SkeletonText width="5rem" />
          </>
        ) : (
          `${films.length.toLocaleString('pt-BR')} ${films.length === 1 ? 'filme' : 'filmes'}`
        )}
      </p>
      {loading ? (
        <div
          aria-busy="true"
          className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[900px]:grid-cols-6"
        >
          {Array.from({ length: 9 }, (_, i) => (
            <FinderCardSkeleton key={i} />
          ))}
        </div>
      ) : films.length === 0 ? (
        <EmptyState
          icon="filter"
          title="Nenhum filme com esses filtros"
          action={
            <Button variant="secondary" onClick={onClear}>
              Limpar filtros
            </Button>
          }
        >
          Tire um dos filtros acima, ou limpe todos para ver o catálogo inteiro.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4 min-[900px]:grid-cols-6">
          {films.map((film, i) => (
            <li key={film.id}>
              <SampleCard film={film} first={i === 0} priority={i < 3} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** A sample film on the one title card (#2718): the first is the app's pick. */
function SampleCard({
  film,
  first,
  priority,
}: {
  film: ReturnType<typeof filterSample>[number]
  first: boolean
  priority: boolean
}) {
  const seal = first ? 'Escolha do app' : undefined
  // The sample has no confidence: the sketch shows a typical one.
  const card = {
    id: film.id,
    title: film.title,
    year: film.year,
    predicted: { value: film.predicted, confidence: 0.8 },
  }
  return (
    <a
      href={`#${film.id}`}
      aria-label={[cardLabel(card), seal].filter(Boolean).join(', ')}
      className={CARD_LINK}
    >
      <FinderCard film={card} seal={seal} priority={priority} />
    </a>
  )
}
