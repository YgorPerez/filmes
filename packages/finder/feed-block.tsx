import { useCallback, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { label } from './access'
import { Artwork, body } from './cinema'
import { cn } from './cn'
import { shortDate } from './dates'
import { BLOCK_ROW, blockRow, FEED_ITEM } from './feed-words'
import { BackLink, PageTitle } from './page-parts'
import { companyText } from './personal'
import {
  PagesFoot,
  usePages,
  type SocialNav,
  type SocialRoute,
} from './social-parts'
import type { BlockHeadView, BlockWatchView } from './social-views'
import { Stars } from './star-scale'
import { starsLabel } from './stars'
import { Button } from './ui/button'
import { useWideRow } from './use-wide-row'

// A block of the Feed (#2960): what one Pessoa saw close together, a row of
// posters on her card in Amigos, whose last place opens the page of all of
// them. The site says the same (`frontend/src/ui/watches-page.tsx`).

/** When she saw the films, and the import they came from. */
export const blockWhen = ({ from, to, source }: BlockHeadView) =>
  FEED_ITEM.when(from && shortDate(from), to && shortDate(to), source)

/** One film: its poster, which opens its page, and her stars. */
function WatchPoster({
  watch,
  nav,
  small = false,
  children,
}: {
  /** In a phone's row of five. */
  small?: boolean
  watch: BlockWatchView
  nav: SocialNav
  children?: ReactNode
}) {
  const { film, title, poster, rating } = watch
  const { openTitle } = nav
  const drawn = (
    <>
      <Artwork
        film={{ id: film, title, poster }}
        lettering={small ? 'small' : true}
      >
        {/* A title on no poster is the colour of the card. */}
        {!poster && (
          <View className="absolute inset-0 rounded-sm border border-line" />
        )}
      </Artwork>
      {rating !== null && <Stars rating={rating} />}
      {children}
    </>
  )
  const said = rating === null ? title : `${title}, ${starsLabel(rating)}`
  return openTitle ? (
    <Button
      size="card"
      focusable
      accessibilityLabel={said}
      className="w-full items-stretch justify-start gap-1"
      onPress={() => openTitle(film)}
    >
      {drawn}
    </Button>
  ) : (
    <View accessible accessibilityLabel={said} className="gap-1 p-1.5">
      {drawn}
    </View>
  )
}

// Each poster's button carries 6dp around it for its focus ring: the row and
// the page take it back at their edges, and it is the 12dp between two.
const CELL = 'min-w-0 flex-1'

/** The card's row: the first posters, and in the last place how many more there are. */
export function BlockRow({
  block,
  open,
  nav,
}: {
  block: BlockHeadView & { readonly watches: readonly BlockWatchView[] }
  open: () => void
  nav: SocialNav
}) {
  const { shown, rest } = blockRow(block.films, block.watches)
  const wide = useWideRow()
  return (
    <View className="mx-[-6px] max-w-[560px] flex-row">
      {shown.map((watch) => (
        <View key={watch.id} className={CELL}>
          <WatchPoster watch={watch} nav={nav} small={!wide} />
        </View>
      ))}
      {rest > 0 && (
        <View className={CELL}>
          <Button
            size="card"
            focusable
            accessibilityLabel={FEED_ITEM.seeAll(block.films)}
            className="w-full items-stretch"
            onPress={open}
          >
            <View className="aspect-[2/3] items-center justify-center rounded-sm bg-raised">
              <Text className="text-title-s text-fg tabular-nums">
                {FEED_ITEM.more(rest)}
              </Text>
            </View>
          </Button>
        </View>
      )}
      {/* Fewer films keep the size of a full row. */}
      {Array.from(
        { length: BLOCK_ROW - shown.length - (rest > 0 ? 1 : 0) },
        (_, i) => (
          <View key={i} className={CELL} />
        ),
      )}
    </View>
  )
}

const UNDER = 'text-caption text-fg-2'

/** The page of a block: every film, a page at a time. */
export function BlockScreen({
  route,
  nav,
  from,
  back,
}: {
  route: Extract<SocialRoute, { kind: 'block' }>
  nav: SocialNav
  /** The page Voltar goes to. */
  from?: string
  back: () => void
}) {
  const { person, block } = route
  const { account } = nav
  const read = useCallback(
    async (before?: string | null) => {
      const page = await account.block(person.handle, block.id, before)
      return { items: page.block.watches, next: page.block.next }
    },
    [account, person.handle, block.id],
  )
  const list = usePages(read)
  // Only the paired TV has room for five.
  const columns = nav.paired ? 5 : 3
  return (
    <>
      <BackLink label={from} onPress={back} />
      <PageTitle>{FEED_ITEM.watchedMany(person.name, block.films)}</PageTitle>
      <Text className={body}>{blockWhen(block)}</Text>
      <View className="m-[-6px] flex-row flex-wrap">
        {list.pages?.items.map((watch) => (
          <View key={watch.id} style={{ width: `${100 / columns}%` }}>
            <WatchPoster watch={watch} nav={nav}>
              <Text className={cn(label, 'text-left')} numberOfLines={2}>
                {watch.title}
              </Text>
              {watch.year !== null && (
                <Text className={UNDER}>{watch.year}</Text>
              )}
              <Company watch={watch} />
            </WatchPoster>
          </View>
        ))}
      </View>
      <PagesFoot list={list} />
    </>
  )
}

/** Who watched a Sessão's film with her. */
function Company({ watch }: { watch: BlockWatchView }) {
  const said = watch.with && companyText(watch.with)
  return said ? <Text className={UNDER}>{said}</Text> : null
}
