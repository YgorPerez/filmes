import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import { heading } from './cinema'
import { FILTER_SCREEN_WORDS } from './filter-facets'
import type { ScrollNode } from './native-refs'
import { BackLink, PageTitle } from './page-parts'
import { pageFrame } from './page-frame'
import { Failed } from './social-parts'
import { theme } from './theme'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { focusRoom, PageFrameContext } from './use-landing'

// The room of O que assistir? and Editar o pedido on the phone and the TV
// (#3192, D28 of #3166): what she chooses scrolls, and what sends it never
// leaves the screen, on the pages too. The phone keeps it at the foot. The TV
// keeps it beside what she chooses, a press of left away from any line, with
// no page to cross.

/** The TV's pane, and the 5% of the screen a TV may cut at its top. */
const PANE = 300
const SAFE = 27

type FrameProps = {
  tv: boolean
  title: string
  /** The way out of the screen, and its name. */
  back: { label: string; go: () => void }
  /** The page open over the request, by its key, and its title. */
  page?: { key: string; title: string }
  closePage: () => void
  /** Takes back what she chose: Limpar, or Descartar edição. */
  undo?: { label: string; press: () => void }
  /** Who it is for and what it asks. */
  says: string
  /** The last send went wrong, about no field. */
  failed?: string
  /** A field was refused: a line's is among the first. */
  refused: boolean
  submit: string
  disabled: boolean
  send: () => void
  children: ReactNode
}

export function AskFrame(props: FrameProps) {
  const { tv, page } = props
  // Where the request stood as a page opened over it.
  const stood = useRef(0)
  // A page starts at its top; the request, where she left it.
  const content = (
    <Scroll
      key={page?.key ?? ''}
      {...props}
      place={() => stood.current}
      keep={(y) => {
        stood.current = y
      }}
    />
  )
  if (tv)
    return (
      <View className="flex-1 flex-row bg-canvas">
        <Pane {...props} />
        {/* Back from the pane, the focus is where it was. */}
        <TVFocusGuideView autoFocus style={{ flex: 1 }}>
          {content}
        </TVFocusGuideView>
      </View>
    )
  return (
    <View className="flex-1 bg-canvas">
      {page && <PageHeader title={page.title} close={props.closePage} />}
      {content}
      <Foot {...props} />
    </View>
  )
}

function Scroll({
  tv,
  title,
  back,
  page,
  undo,
  place,
  keep,
  refused,
  children,
}: FrameProps & { place: () => number; keep: (y: number) => void }) {
  const [frame] = useState(pageFrame)
  const node = useRef<ScrollNode>(null)
  const placed = useRef(false)
  useEffect(() => {
    if (refused && !page) frame.top()
  }, [refused, page, frame])
  const { gutter, gutterWide, section } = theme.spacing
  return (
    <ScrollView
      ref={(next) => {
        node.current = next
        frame.attach(next)
      }}
      onScroll={(event) => {
        frame.scrolled(event)
        if (!page) keep(event.nativeEvent.contentOffset.y)
      }}
      scrollEventThrottle={16}
      onContentSizeChange={() => {
        // Once: from then on she moves it. The TV's goes with the focus.
        if (page || placed.current) return
        placed.current = true
        if (!tv && place() > 0)
          node.current?.scrollTo({ y: place(), animated: false })
      }}
      fadingEdgeLength={focusRoom}
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal: tv ? gutterWide : gutter,
        paddingTop: tv ? SAFE : page ? 16 : 12,
        paddingBottom: section,
        gap: 24,
      }}
    >
      <PageFrameContext value={frame}>
        {!tv && !page && (
          <View className="gap-1">
            <BackLink preferred={false} label={back.label} onPress={back.go} />
            {/* As tall as the button that comes with a first choice. */}
            <View className="min-h-[50px] flex-row items-center gap-3">
              <View className="min-w-0 flex-1">
                <PageTitle>{title}</PageTitle>
              </View>
              {undo && <Undo {...undo} />}
            </View>
          </View>
        )}
        {children}
      </PageFrameContext>
    </ScrollView>
  )
}

function Undo({
  label,
  press,
  wide = false,
}: NonNullable<FrameProps['undo']> & {
  /** As wide as the send, its words centred as the send's are. */
  wide?: boolean
}) {
  return (
    <Button
      variant="quiet"
      focusable
      className={wide ? 'mx-[-3px] items-center' : 'mr-[-9px] self-start'}
      onPress={press}
    >
      <Words className="text-brand-ink">{label}</Words>
    </Button>
  )
}

/** A page's header on the phone, as Filtros' pages have it. */
function PageHeader({ title, close }: { title: string; close: () => void }) {
  return (
    <View
      className="min-h-14 flex-row items-center gap-2 border-b border-line py-1"
      style={{ paddingLeft: 4, paddingRight: theme.spacing.gutter }}
    >
      <Button
        variant="quiet"
        focusable
        className="ml-0 w-[50px] items-center"
        accessibilityLabel={FILTER_SCREEN_WORDS.back}
        onPress={close}
      >
        <Text
          accessible={false}
          maxFontSizeMultiplier={1.4}
          className="text-title-l text-fg"
        >
          ‹
        </Text>
      </Button>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        className={heading + ' min-w-0 flex-1'}
      >
        {title}
      </Text>
    </View>
  )
}

function Submit({ submit, disabled, send }: FrameProps) {
  return (
    <Button
      variant="primary"
      focusable
      disabled={disabled}
      className="items-center"
      onPress={send}
    >
      <Words maxFontSizeMultiplier={1.4} className="text-center">
        {submit}
      </Words>
    </Button>
  )
}

/** The phone's foot: who and what, and the screen's one velvet. */
function Foot(props: FrameProps) {
  const { says, failed } = props
  return (
    <View className="gap-2 border-t border-line bg-raised px-gutter py-3">
      {failed && <Failed>{failed}</Failed>}
      <View className="flex-row items-center gap-3">
        <Text
          numberOfLines={2}
          accessibilityLiveRegion="polite"
          className="min-w-0 flex-1 text-caption text-fg-2"
        >
          {says}
        </Text>
        <Submit {...props} />
      </View>
    </View>
  )
}

/** The TV's pane: where she is, who and what, and the send. */
function Pane(props: FrameProps) {
  const { title, page, says, failed, undo } = props
  return (
    <View
      className="justify-between gap-4 border-r border-line bg-raised"
      style={{
        width: PANE,
        paddingLeft: theme.spacing.gutterWide,
        paddingRight: 24,
        paddingVertical: SAFE,
      }}
    >
      <View className="shrink gap-2">
        {page && <Text className="text-body-m text-fg-2">{title}</Text>}
        <PageTitle>{page?.title ?? title}</PageTitle>
        <Text
          numberOfLines={8}
          accessibilityLiveRegion="polite"
          className="shrink text-body-m text-fg-2"
        >
          {says}
        </Text>
      </View>
      <View className="gap-3">
        {failed && <Failed>{failed}</Failed>}
        {/* Over the send, which stays where it is as this comes and goes. */}
        {undo && <Undo {...undo} wide />}
        <Submit {...props} />
      </View>
    </View>
  )
}
