// The Aparência da legenda of Reprodução on the phone and the TV: the preview,
// the ready styles and Personalizar (#3369), a sheet on the phone and a page on
// the TV, with the preview over the choices that change it. The site's is
// `subtitle-appearance-fields.tsx`.
import { useRef, useState } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import { Modal } from './page-modal'
import { Choice, label, link } from './access'
import { pageFrame } from './page-frame'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { Slider, type Range } from './slider'
import {
  CUSTOMIZE,
  PADRAO,
  SAMPLE_CUE,
  SUBTITLE_PRESETS,
  TINT_CONTROLS,
  colourOf,
  cueData,
  lookControls,
  lostWords,
  presetOf,
  rangeOf,
  subtitleHeight,
  tintOf,
  withRange,
  withTint,
  type LookControl,
  type SubtitleAppearance,
} from './subtitle-appearance'
import { Dialog, DialogContent } from './ui/dialog'
import { focusRoom, PageFrameContext } from './use-landing'
import { BarRoom } from './viewport-root'

type Look = {
  look: SubtitleAppearance
  /** `moving`: a slider is on its way, and more is to come. */
  update: (look: SubtitleAppearance, moving?: boolean) => void
}
type Of<K extends LookControl['kind']> = Extract<LookControl, { kind: K }>

/** The preview and the ready styles; every choice of a look of her own is
 * in Personalizar. */
export function CaptionLook({
  look,
  television,
  update,
}: Look & { television: boolean }) {
  const [open, setOpen] = useState(false)
  const preset = presetOf(look)
  const Customize = television ? CustomizePage : CustomizeSheet
  return (
    <>
      <CaptionPreview look={look} />
      <View className="flex-row flex-wrap gap-2">
        {SUBTITLE_PRESETS.map(({ id, label: text, values }) => (
          <Choice
            key={id}
            compact
            selected={preset?.id === id}
            onPress={() => preset?.id !== id && update(values)}
          >
            <Text className={label}>{text}</Text>
          </Choice>
        ))}
        {!preset && (
          <Choice compact selected onPress={() => setOpen(true)}>
            <Text className={label}>Personalizada</Text>
          </Choice>
        )}
      </View>
      <ListRow title={CUSTOMIZE.open} onPress={() => setOpen(true)} />
      {open && (
        <Customize look={look} update={update} close={() => setOpen(false)} />
      )}
    </>
  )
}

type Customizing = Look & { close: () => void }

/** The phone's: Back, a press in the room behind and Fechar close it. */
function CustomizeSheet({ look, update, close }: Customizing) {
  return (
    <Dialog open onOpenChange={(open) => open || close()}>
      <DialogContent
        side="bottom"
        overlayClassName="bg-scrim opacity-100"
        className="max-h-[90%] max-w-[620px] gap-3 self-center p-4 pb-2"
      >
        <View className="flex-row items-center gap-3">
          <Text accessibilityRole="header" className={label + ' flex-1'}>
            {CUSTOMIZE.title}
          </Text>
          <Choice quiet onPress={close}>
            <Text className={link}>Fechar</Text>
          </Choice>
        </View>
        <CaptionPreview look={look} medium={20} />
        <Choices look={look} update={update} />
        <Undo update={update} />
      </DialogContent>
    </Dialog>
  )
}

/** The TV's: a page of its own, which opens on the size she has. */
function CustomizePage({ look, update, close }: Customizing) {
  return (
    <Modal onRequestClose={close}>
      <BarRoom className="bg-canvas">
        <View className="w-full max-w-[864px] flex-1 gap-3 self-center pt-7">
          <View className="flex-row items-center gap-6">
            <BackLink label="Reprodução" preferred={false} onPress={close} />
            <View className="flex-1">
              <PageTitle>{CUSTOMIZE.title}</PageTitle>
            </View>
            <Undo update={update} />
          </View>
          <CaptionPreview look={look} medium={26} />
          <Choices look={look} update={update} television />
        </View>
      </BarRoom>
    </Modal>
  )
}

function Undo({ update }: Pick<Look, 'update'>) {
  return (
    <Choice quiet onPress={() => update(PADRAO)}>
      <Text className={link}>{CUSTOMIZE.undo}</Text>
    </Choice>
  )
}

type Holding = { hold: (on: boolean) => void }

/** A slider of the look, which follows the finger. A touch that scrolls the
 * page instead puts back what it had. */
function LiveSlider({
  name,
  said,
  value,
  range,
  move,
  hold,
  preferred,
}: Holding & {
  name: string
  said: string
  value: number
  range: Range
  move: (to: number) => void
  preferred?: boolean
}) {
  const before = useRef<number>(undefined)
  return (
    <Slider
      name={name}
      said={said}
      value={value}
      range={range}
      preferred={preferred}
      drag={{
        hold,
        follow(to) {
          if (before.current === undefined) before.current = value
          if (to !== value) move(to)
        },
        settle(at) {
          const to = at === undefined ? before.current : at
          before.current = undefined
          if (to !== undefined && to !== value) move(to)
        },
      }}
    />
  )
}

/** Any colour (#3945): on the TV, sliders of hue and brightness. */
function OwnColour({
  label: name,
  value,
  change,
  television,
  hold,
}: Holding & {
  label: string
  value: string
  change: (colour: string) => void
  television: boolean
}) {
  // Black and white have no hue: the sliders keep the one she chose.
  const [kept, keep] = useState(() => tintOf(value))
  const tint = colourOf(kept) === value ? kept : tintOf(value)
  return (
    <View className="gap-2">
      {TINT_CONTROLS.map(
        ({ part, label: title, unit, ...range }) =>
          (part !== 'saturation' || !television) && (
            <LiveSlider
              key={part}
              name={`${name}, ${title.toLowerCase()}`}
              said={Math.round(tint[part]) + unit}
              value={Math.round(tint[part])}
              range={range}
              hold={hold}
              move={(to) => {
                const next = withTint(tint, part, to)
                keep(next)
                change(colourOf(next))
              }}
            />
          ),
      )}
    </View>
  )
}

const Swatch = ({ colour }: { colour: string }) => (
  <View
    className="size-4 rounded-full border border-line-strong"
    style={{ backgroundColor: colour }}
  />
)

/** One of a few: the ready colours have "Outra cor" beside them. */
function Listed({
  control: { kind, field, label: title, options },
  look,
  update,
  television,
  hold,
}: Look & Holding & { control: Of<'colour' | 'list'>; television: boolean }) {
  const value = look[field]
  const [mixing, mix] = useState(false)
  const own = !options.some(([id]) => id === value)
  const other = own ? `${CUSTOMIZE.colour} · ${value}` : CUSTOMIZE.colour
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className={label}>
        {title}
      </Text>
      {/* Right from a row's last choice would jump to Voltar ao Padrão,
          where the next press undoes them all. */}
      <TVFocusGuideView
        trapFocusRight
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
      >
        {options.map(([id, text]) => (
          <Choice
            key={id}
            compact
            selected={id === value}
            accessibilityLabel={title + ', ' + text}
            onPress={() => id !== value && update({ ...look, [field]: id })}
          >
            <View className="flex-row items-center gap-2">
              {kind === 'colour' && <Swatch colour={id} />}
              <Text className={label}>{text}</Text>
            </View>
          </Choice>
        ))}
        {kind === 'colour' && (
          // A row of its own: once it says her colour it would wrap, and push
          // the slider away from under her finger.
          <View className="w-full flex-row">
            <Choice
              compact
              selected={own}
              expanded={mixing}
              accessibilityLabel={title + ', ' + other}
              onPress={() => mix(!mixing)}
            >
              <View className="flex-row items-center gap-2">
                {own && <Swatch colour={value} />}
                <Text className={label}>{other}</Text>
              </View>
            </Choice>
          </View>
        )}
      </TVFocusGuideView>
      {mixing && (
        <OwnColour
          label={title}
          value={value}
          change={(colour) => update({ ...look, [field]: colour }, true)}
          television={television}
          hold={hold}
        />
      )}
    </View>
  )
}

/** Every choice, open: the preview over them answers each one. */
function Choices({
  look,
  update,
  television = false,
}: Look & { television?: boolean }) {
  // Its own scroll, not the page's behind it.
  const [frame] = useState(pageFrame)
  // The finger is on a slider: nothing scrolls under it.
  const [held, hold] = useState(false)
  const lost = lostWords(look)
  return (
    <>
      {lost && (
        <Text accessibilityLiveRegion="polite" className="text-body-m text-fg">
          {lost}
        </Text>
      )}
      <ScrollView
        ref={(node) => frame.attach(node)}
        onScroll={frame.scrolled}
        scrollEventThrottle={16}
        scrollEnabled={!held}
        fadingEdgeLength={focusRoom}
        className="mx-[-3px] shrink"
        contentContainerClassName="gap-5 p-[3px] pb-10"
      >
        <PageFrameContext value={frame}>
          {lookControls(look).map((control) => {
            if (control.kind !== 'range')
              return (
                <Listed
                  key={control.field}
                  control={control}
                  look={look}
                  update={update}
                  television={television}
                  hold={hold}
                />
              )
            const { field, label: name } = control
            const { value, text } = rangeOf(look, control)
            return (
              <LiveSlider
                key={field}
                name={name}
                said={text}
                value={value}
                range={control}
                hold={hold}
                // Where the TV's remote starts.
                preferred={field === 'subtitleScale'}
                move={(to) => update(withRange(look, field, to), true)}
              />
            )
          })}
        </PageFrameContext>
      </ScrollView>
    </>
  )
}

const FAMILIES: Record<string, string> = {
  sans: 'sans-serif',
  serif: 'serif',
  mono: 'monospace',
}
const EDGES: Record<string, { offset: number; blur: number }> = {
  shadow: { offset: 1.5, blur: 3 },
  raised: { offset: 1, blur: 1 },
}
/** React Native strokes no letter: the outline is the line in its colour, drawn
 * on each side of it. */
const OUTLINE = [
  [-0.012, 0],
  [0.012, 0],
  [0, -0.012],
  [0, 0.012],
] as const

function CaptionLine({
  look,
  medium,
}: {
  look: SubtitleAppearance
  medium: number
}) {
  const size = medium * cueData(look).style['--cue-scale']
  const edge = EDGES[look.subtitleEdge]
  const letters = {
    paddingHorizontal: 6,
    fontFamily: FAMILIES[look.subtitleFont],
    fontSize: size,
    fontWeight: '500',
    lineHeight: size * 1.3,
    textAlign: 'center',
  } as const
  return (
    <>
      {look.subtitleEdge === 'outline' &&
        OUTLINE.map(([left, top]) => (
          <Text
            maxFontSizeMultiplier={1}
            key={left + ',' + top}
            className="absolute inset-0"
            style={{
              ...letters,
              color: look.subtitleEdgeColor,
              transform: [
                { translateX: left * look.subtitleEdgeWidth },
                { translateY: top * look.subtitleEdgeWidth },
              ],
            }}
          >
            {SAMPLE_CUE}
          </Text>
        ))}
      <Text
        // As in the player, whatever the phone's font size.
        maxFontSizeMultiplier={1}
        style={{
          ...letters,
          color: look.subtitleColor,
          ...(edge && {
            textShadowColor: look.subtitleEdgeColor,
            textShadowOffset: { width: edge.offset, height: edge.offset },
            textShadowRadius: edge.blur,
          }),
        }}
      >
        {SAMPLE_CUE}
      </Text>
    </>
  )
}

/** A line over the brightest picture and the darkest, as on the site. */
function CaptionPreview({
  look,
  medium = 16,
}: {
  look: SubtitleAppearance
  /** The letters of Média. */
  medium?: number
}) {
  const top = look.subtitlePosition === 'top'
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        'Prévia da legenda: ' + (presetOf(look)?.label ?? 'Personalizada')
      }
      className="h-36 flex-row overflow-hidden rounded-md border border-line"
    >
      <View className="flex-1 bg-subtitle-white" />
      <View className="flex-1 bg-subtitle-edge" />
      {/* The room under the line gives way before the line does: at the largest
        size and height it stays whole inside the picture (#3946). */}
      <View
        className={
          'absolute inset-0 items-center ' +
          (top ? 'justify-start' : 'justify-end')
        }
      >
        {top && <View style={{ flexBasis: '6%' }} />}
        <View className="shrink-0">
          <View
            className="absolute inset-0 rounded-sm"
            style={{
              backgroundColor: look.subtitleBackgroundColor,
              opacity: look.subtitleBackground / 100,
            }}
          />
          <CaptionLine look={look} medium={medium} />
        </View>
        {!top && (
          <View
            className="shrink"
            style={{ flexBasis: `${subtitleHeight(look.subtitlePosition)}%` }}
          />
        )}
      </View>
    </View>
  )
}
