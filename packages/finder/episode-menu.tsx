// An episode's ⋯ and its sheet on the phone and the TV (#2977, map #2937
// D24), as the site's (`frontend/src/ui/episode-menu.tsx`): the whole
// synopsis, Vi até aqui with its undo, the downloads and, on the phone, her
// own file. Where one action alone applies, it stands in the ⋯'s place.
import { useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView } from 'react-native'
import { More } from './card-menu'
import type { Episode } from './client'
import {
  EPISODE_MENU,
  MARK_SHORT,
  MARK_WORDS,
  type EpisodeMark,
} from './episode-marks'
import type { ViewNode } from './native-refs'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'

/** Vi até aqui on an episode, or what it became once pressed. */
export type EpisodeHistory = {
  state: EpisodeMark
  /** Whose Histórico it changes. */
  name: string
  press: () => void
}

/** The downloads and her own file: `close` for what leaves the page, `first`
 * where the remote starts on them. */
export type EpisodeExtras = (sheet: {
  close: () => void
  first: boolean
}) => ReactNode

/** One button all along, so the TV's focus stays on it. */
export function HistoryButton({
  history,
  code,
  first = false,
  compact = false,
}: {
  history: EpisodeHistory
  code: string
  /** The remote starts on it. */
  first?: boolean
  compact?: boolean
}) {
  const { state, name, press } = history
  return (
    <Button
      variant={compact ? 'quiet' : 'secondary'}
      size={compact ? 'chip' : 'default'}
      focusable
      hasTVPreferredFocus={first}
      accessibilityLabel={[MARK_WORDS[state], code, name].join(', ')}
      accessibilityState={{ busy: state === 'saving' }}
      onPress={press}
    >
      <Text>{(compact ? MARK_SHORT : MARK_WORDS)[state]}</Text>
    </Button>
  )
}

function Extras({
  more,
  ...sheet
}: { more: EpisodeExtras } & Parameters<EpisodeExtras>[0]) {
  return more(sheet)
}

export function EpisodeMenu({
  item,
  history,
  more,
  television = Platform.isTV,
}: {
  item: Episode
  history?: EpisodeHistory
  more?: EpisodeExtras
  television?: boolean
}) {
  const [open, setOpen] = useState(false)
  const dots = useRef<ViewNode>(null)
  function close() {
    setOpen(false)
    landFocus(television, dots.current)
  }
  return (
    <>
      <Pressable
        ref={dots}
        focusable
        accessibilityRole="button"
        accessibilityLabel={EPISODE_MENU.more(item.code)}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        className="-mr-3 -mt-2 min-h-12 min-w-12 items-center justify-center rounded-md border-[3px] border-transparent focus:border-fg"
      >
        <More bare />
      </Pressable>
      <Dialog open={open} onOpenChange={(next) => next || close()}>
        <DialogContent
          side={television ? 'center' : 'bottom'}
          className={television ? 'max-w-3xl' : undefined}
        >
          {/* The sheet has a scroll of its own, not the page's. */}
          <PageFrameContext value={null}>
            <ScrollView
              className="grow-0"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-3 p-4"
            >
              <Text accessibilityRole="header" className="text-title-m text-fg">
                {item.code} · {item.title}
              </Text>
              {item.synopsis && (
                <Text className="text-body-m text-fg">{item.synopsis}</Text>
              )}
              {history && (
                <HistoryButton history={history} code={item.code} first />
              )}
              {more && <Extras more={more} close={close} first={!history} />}
              {/* The TV has Back. */}
              {!television && (
                <Button
                  variant="quiet"
                  focusable
                  className="items-center"
                  onPress={close}
                >
                  <Text>{EPISODE_MENU.close}</Text>
                </Button>
              )}
            </ScrollView>
          </PageFrameContext>
        </DialogContent>
      </Dialog>
    </>
  )
}
