// The Aparência da legenda of Reprodução on the phone and the TV: the preview,
// the ready styles and Personalizar (#3369), a sheet on the phone and a page on
// the TV, with the preview over the choices that change it. The site's is
// `subtitle-appearance-fields.tsx`.
import { useState } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import { Modal } from './page-modal'
import { Choice, label, link } from './access'
import { pageFrame } from './page-frame'
import { BackLink, ListRow, PageTitle } from './page-parts'
import {
  CUSTOMIZE,
  PADRAO,
  SAMPLE_CUE,
  SUBTITLE_PRESETS,
  appearanceChoices,
  cueData,
  presetOf,
  subtitleHeight,
  withChoice,
  type SubtitleAppearance,
} from './subtitle-appearance'
import { tokens } from './theme.gen'
import { Dialog, DialogContent } from './ui/dialog'
import { focusRoom, PageFrameContext } from './use-landing'
import { BarRoom } from './viewport-root'

type Look = {
  look: SubtitleAppearance
  update: (look: SubtitleAppearance) => void
}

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
          <Choices look={look} update={update} />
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

/** Every choice, open: the preview over them answers each press. */
function Choices({ look, update }: Look) {
  // Its own scroll, not the page's behind it.
  const [frame] = useState(pageFrame)
  // Where the TV's remote starts; from then on it is hers.
  const [first] = useState(look.subtitleSize)
  return (
    <ScrollView
      ref={(node) => frame.attach(node)}
      onScroll={frame.scrolled}
      scrollEventThrottle={16}
      fadingEdgeLength={focusRoom}
      className="mx-[-3px] shrink"
      contentContainerClassName="gap-5 p-[3px] pb-10"
    >
      <PageFrameContext value={frame}>
        {appearanceChoices(look).map(({ field, title, value, options }) => (
          <View key={field} className="gap-2">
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
                  preferred={field === 'subtitleSize' && id === first}
                  accessibilityLabel={title + ', ' + text}
                  onPress={() =>
                    id !== value && update(withChoice(look, field, id))
                  }
                >
                  <Text className={label}>{text}</Text>
                </Choice>
              ))}
            </TVFocusGuideView>
          </View>
        ))}
      </PageFrameContext>
    </ScrollView>
  )
}

const { color } = tokens
const COLORS: Record<string, string> = {
  white: color['subtitle-white'],
  yellow: color['subtitle-yellow'],
  cyan: color['subtitle-cyan'],
  green: color['subtitle-green'],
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
/** React Native strokes no letter: the outline is the line in black, drawn
 * on each side of it. */
const OUTLINE = [
  [-1.2, 0],
  [1.2, 0],
  [0, -1.2],
  [0, 1.2],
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
            className="absolute inset-0 text-subtitle-edge"
            style={{
              ...letters,
              transform: [{ translateX: left }, { translateY: top }],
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
          color: COLORS[look.subtitleStyle],
          ...(edge && {
            textShadowColor: color['subtitle-edge'],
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
      <View
        className="absolute inset-x-0 items-center"
        style={
          look.subtitlePosition === 'top'
            ? { top: '6%' }
            : { bottom: `${subtitleHeight(look.subtitlePosition)}%` }
        }
      >
        <View>
          <View
            className="absolute inset-0 rounded-sm bg-subtitle-edge"
            style={{ opacity: look.subtitleBackground / 100 }}
          />
          <CaptionLine look={look} medium={medium} />
        </View>
      </View>
    </View>
  )
}
