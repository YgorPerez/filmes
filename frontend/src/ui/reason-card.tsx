import {
  REASONS,
  drawnPicture,
  pictureWords,
  reasonFoot,
  type ReasonLine,
  type ReasonPicture,
} from '@filmes/finder/title-reasons'
import { ReasonImages } from '@filmes/finder/reason-images'
import { type ComponentProps, use, useId, useState } from 'react'
import { TitlesInItalics } from './ds/film-header'
import { Icon, InlineIcon } from './ds/icons'
import { Sheet } from './ds/sheet'

// The card of one reason (#4527): its picture, its sentence and where it came
// from. Every card has the same size, so the sentence has four lines; the card
// opens the whole reason, with what it joins.

/** What the card draws. An image that fails leaves the others, and with none
 * the card has an icon. */
function useWorking(picture: ReasonPicture | undefined) {
  const address = use(ReasonImages)
  const [broken, setBroken] = useState<readonly string[]>([])
  const fail = (id: string) =>
    setBroken((now) => (now.includes(id) ? now : [...now, id]))
  const image = (id: string) => ({
    src: address(id),
    alt: '',
    /** One that failed before hydration fired no `onError` React saw. */
    ref: (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth === 0) fail(id)
    },
    onError: () => fail(id),
  })
  return { ...drawnPicture(picture, broken), image }
}

type Working = ReturnType<typeof useWorking>

const Face = ({ face, image }: { face: string } & Pick<Working, 'image'>) => (
  <img
    {...image(face)}
    width={72}
    height={72}
    loading="lazy"
    decoding="async"
    className="size-18 rounded-full bg-sunken object-cover"
  />
)

/** TMDB's w185, the one width the address gives. */
const Poster = ({
  id,
  image,
  ...rest
}: { id: string } & Pick<Working, 'image'> &
  Pick<ComponentProps<'img'>, 'className' | 'style'>) => (
  <img
    {...image(id)}
    width={185}
    height={278}
    loading="lazy"
    decoding="async"
    {...rest}
  />
)

/** Where each poster stands, so that one, two or three fill the same box. */
const FAN = [
  [''],
  ['-translate-x-3', 'translate-x-3'],
  ['-translate-x-5', '', 'translate-x-5'],
] as const

function Picture({ face, titles, icon, image }: Working) {
  if (face) return <Face face={face} image={image} />
  const places = FAN[titles.length - 1]
  if (!places)
    return (
      <span className="flex size-18 items-center justify-center rounded-full border border-line bg-sunken text-fg-2">
        {icon === 'you' ? (
          <Icon name="you" size={28} />
        ) : (
          <InlineIcon name={icon} className="size-7" />
        )}
      </span>
    )
  return titles.map(({ id }, place) => (
    <Poster
      key={id}
      id={id}
      image={image}
      // The first, the one that counts most, is on top.
      style={{ zIndex: titles.length - place }}
      className={`absolute h-[66px] w-11 rounded-sm border border-raised bg-sunken object-cover ${places[place]}`}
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
  const { face, titles, image } = working
  return (
    <div className="flex flex-col gap-4 font-ui text-body-m text-fg">
      {face && <Face face={face} image={image} />}
      <p className="text-pretty">
        <TitlesInItalics text={text} />
        {source && <Source>{source}</Source>}
      </p>
      {titles.length > 0 && (
        <ul className="grid grid-cols-3 gap-3">
          {titles.map(({ id, title }) => (
            <li key={id} className="flex flex-col gap-1.5 text-caption">
              <Poster
                id={id}
                image={image}
                className="aspect-[2/3] h-auto w-full max-w-30 rounded-sm bg-sunken object-cover"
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
  const shows = pictureWords(line, working)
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
