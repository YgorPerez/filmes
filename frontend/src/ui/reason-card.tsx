import {
  REASONS,
  drawnPicture,
  pictureWords,
  reasonFoot,
  type ReasonLine,
  type ReasonPicture,
} from '@filmes/finder/title-reasons'
import { useId, useState } from 'react'
import { TitlesInItalics } from './ds/film-header'
import { InlineIcon } from './ds/icons'
import { Sheet } from './ds/sheet'
import { TmdbImage } from './ds/tmdb-image'

// The card of one reason (#4527): its picture, its sentence and where it came
// from. Every card has the same size, so the sentence has four lines; the card
// opens the whole reason, with what it joins.

/** The pictures of `line` that load. One that fails leaves the others, and
 * with none the card has the icon. */
function useWorking(picture: ReasonPicture | undefined) {
  const [broken, setBroken] = useState<readonly string[]>([])
  const fail = (url: string) =>
    setBroken((now) => (now.includes(url) ? now : [...now, url]))
  /** One that failed before hydration fired no `onError` React saw. */
  const watch = (url: string) => ({
    ref: (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth === 0) fail(url)
    },
    onError: () => fail(url),
  })
  return { ...drawnPicture(picture, broken), watch }
}

type Working = ReturnType<typeof useWorking>

const Face = ({ face, watch }: { face: string } & Pick<Working, 'watch'>) => (
  <img
    src={face}
    alt=""
    width={72}
    height={72}
    loading="lazy"
    decoding="async"
    className="size-18 rounded-full bg-sunken object-cover"
    {...watch(face)}
  />
)

/** Where each poster stands, so that one, two or three fill the same box. */
const FAN = [
  [''],
  ['-translate-x-3', 'translate-x-3'],
  ['-translate-x-5', '', 'translate-x-5'],
] as const

function Picture({ face, titles, watch }: Working) {
  if (face) return <Face face={face} watch={watch} />
  const places = FAN[titles.length - 1]
  if (!places)
    return (
      <span className="flex size-18 items-center justify-center rounded-full border border-line bg-sunken text-fg-2">
        <InlineIcon name="film" className="size-7" />
      </span>
    )
  return titles.map(({ id, poster }, place) => (
    <TmdbImage
      key={id}
      src={poster}
      kind="poster"
      sizes="44px"
      alt=""
      // The first, the one that counts most, is on top.
      style={{ zIndex: titles.length - place }}
      className={`absolute h-[66px] w-11 rounded-sm border border-raised bg-sunken object-cover ${places[place]}`}
      {...watch(poster)}
    />
  ))
}

/** For the title or against it, by its shape as well as its colour. */
const Mark = ({ against }: { against: boolean }) => (
  <span
    className={`absolute right-0 bottom-0 z-10 flex size-6 items-center justify-center rounded-full border-2 border-raised ${against ? 'bg-fg text-raised' : 'bg-brand text-on-brand'}`}
  >
    <InlineIcon name={against ? 'close' : 'check'} className="size-3.5" />
  </span>
)

const Source = ({ children }: { children: string }) => (
  <span className="block text-caption text-fg-2">
    {REASONS.source(children)}
  </span>
)

/** The whole reason: nothing cut, the titles of its posters by name, and the
 * Evidências it joins. */
function Whole({ line, working }: { line: ReasonLine; working: Working }) {
  const from = useId()
  const { text, source, details } = line
  const { face, titles, watch } = working
  return (
    <div className="flex flex-col gap-4 font-ui text-body-m text-fg">
      {face && <Face face={face} watch={watch} />}
      <p className="text-pretty">
        <TitlesInItalics text={text} />
        {source && <Source>{source}</Source>}
      </p>
      {titles.length > 0 && (
        <ul className="grid grid-cols-3 gap-3">
          {titles.map(({ id, title, poster }) => (
            <li key={id} className="flex flex-col gap-1.5 text-caption">
              <TmdbImage
                src={poster}
                kind="poster"
                sizes="120px"
                alt=""
                className="aspect-[2/3] h-auto w-full max-w-30 rounded-sm bg-sunken object-cover"
                {...watch(poster)}
              />
              {title}
            </li>
          ))}
        </ul>
      )}
      {details && (
        <section
          aria-labelledby={from}
          className="flex flex-col gap-3 border-t border-line pt-4"
        >
          <h3 id={from} className="text-title-s">
            {REASONS.from}
          </h3>
          <ul className="flex flex-col gap-3">
            {details.map((detail) => (
              <li key={`${detail.text}:${detail.source ?? ''}`}>
                <TitlesInItalics text={detail.text} />
                {detail.source && <Source>{detail.source}</Source>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function ReasonCard({
  line,
  against = false,
}: {
  line: ReasonLine
  against?: boolean | undefined
}) {
  const [open, setOpen] = useState(false)
  const working = useWorking(line.picture)
  const shows = pictureWords(line)
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex w-full cursor-pointer items-center gap-4 rounded-md border border-line bg-raised p-3 text-left font-ui text-fg hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="relative flex h-18 w-21 shrink-0 items-center justify-center">
          <Picture {...working} />
          <Mark against={against} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex h-[4lh] items-center text-body-m">
            <span className="line-clamp-4">
              <TitlesInItalics text={line.text} />
            </span>
          </span>
          {shows && <span className="sr-only"> {shows} </span>}
          <span className="mt-1 block h-[1lh] truncate text-caption text-fg-2">
            {reasonFoot(line)}
          </span>
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={REASONS.whole}>
        <Whole line={line} working={working} />
      </Sheet>
    </li>
  )
}
