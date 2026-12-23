// Reprodução on the phone and the TV (#2961): the site's groups, in its
// order (`audio-profile-page.tsx`).
import { type ReactNode, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { ListRow, SectionTitle } from './page-parts'
import {
  LANGUAGES,
  PLAYBACK_QUALITIES,
  PREFERRED_AUDIO,
  type PlaybackPreferences,
} from './settings'
import { ChoiceField, PreferenceSwitch } from './settings-screens'
import {
  APPEARANCE_CHOICES,
  SUBTITLE_PRESETS,
  cueData,
  presetOf,
  subtitleHeight,
  type SubtitleAppearance,
} from './subtitle-appearance'
import { tokens } from './theme.gen'

type Update = (patch: Partial<PlaybackPreferences>) => void

const QUALITIES = PLAYBACK_QUALITIES.map(
  ({ value, label: text }) => [value, text] as const,
)

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </View>
  )
}

export function PlaybackSettings({
  person,
  playback,
  save,
}: {
  person: string
  playback: PlaybackPreferences
  save: (command: {
    action: 'playback'
    person: string
    profile: PlaybackPreferences
  }) => void
}) {
  const update: Update = (patch) =>
    save({ action: 'playback', person, profile: { ...playback, ...patch } })
  return (
    <View className="gap-section">
      <Group title="Áudio">
        <ChoiceField
          title="Idioma de áudio preferido"
          options={PREFERRED_AUDIO}
          value={playback.preferredAudioLanguage}
          choose={(preferredAudioLanguage) =>
            update({ preferredAudioLanguage })
          }
        />
        <ChoiceField
          title="Idioma de áudio alternativo"
          options={LANGUAGES}
          value={playback.fallbackAudioLanguage}
          choose={(fallbackAudioLanguage) => update({ fallbackAudioLanguage })}
        />
      </Group>
      <Group title="Legendas">
        <ChoiceField
          title="Idioma das legendas"
          options={LANGUAGES}
          value={playback.subtitleLanguage}
          // The first language cannot also be one of the next.
          choose={(subtitleLanguage) =>
            update({
              subtitleLanguage,
              subtitleFallbacks: playback.subtitleFallbacks.filter(
                (language) => language !== subtitleLanguage,
              ),
            })
          }
        />
        <PreferenceSwitch
          title="Só mostrar legendas quando o áudio não estiver no meu idioma"
          on={playback.subtitlesOnlyWhenAudioDiffers}
          toggle={() =>
            update({
              subtitlesOnlyWhenAudioDiffers:
                !playback.subtitlesOnlyWhenAudioDiffers,
            })
          }
        />
        <PreferenceSwitch
          title="Sincronizar automaticamente as legendas feitas para outra versão do filme"
          on={playback.subtitleAutosync}
          toggle={() =>
            update({ subtitleAutosync: !playback.subtitleAutosync })
          }
        />
      </Group>
      <Group title="Aparência da legenda">
        <CaptionLook look={playback} update={update} />
      </Group>
      <Group title="Vídeo">
        <ChoiceField
          title="Qualidade"
          options={QUALITIES}
          value={String(playback.maxResolution)}
          choose={(value) => update({ maxResolution: Number(value) })}
        />
      </Group>
      <Group title="Episódios">
        <PreferenceSwitch
          title="Reproduzir o próximo episódio automaticamente"
          on={playback.autoplay}
          toggle={() => update({ autoplay: !playback.autoplay })}
        />
      </Group>
    </View>
  )
}

/** The preview and the ready styles; every choice of a look of her own is
 * folded under Personalizar. */
function CaptionLook({
  look,
  update,
}: {
  look: SubtitleAppearance
  update: Update
}) {
  const [custom, setCustom] = useState(false)
  const preset = presetOf(look)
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
          <Choice compact selected onPress={() => setCustom(true)}>
            <Text className={label}>Personalizada</Text>
          </Choice>
        )}
      </View>
      <ListRow
        title="Personalizar"
        expanded={custom}
        onPress={() => setCustom(!custom)}
      />
      {custom &&
        APPEARANCE_CHOICES.map(([field, title, options]) => (
          <ChoiceField
            key={field}
            title={title}
            options={options}
            value={String(look[field])}
            choose={(value) =>
              update({
                [field]: field === 'subtitleBackground' ? Number(value) : value,
              })
            }
          />
        ))}
    </>
  )
}

const SAMPLE = 'Assim fica a legenda.'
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

function CaptionLine({ look }: { look: SubtitleAppearance }) {
  const size = 16 * cueData(look).style['--cue-scale']
  const edge = EDGES[look.subtitleEdge]
  const letters = {
    paddingHorizontal: 6,
    fontFamily: FAMILIES[look.subtitleFont],
    fontSize: size,
    fontWeight: '500',
    lineHeight: size * 1.3,
  } as const
  return (
    <>
      {look.subtitleEdge === 'outline' &&
        OUTLINE.map(([left, top]) => (
          <Text
            key={left + ',' + top}
            className="absolute inset-0 text-subtitle-edge"
            style={{
              ...letters,
              transform: [{ translateX: left }, { translateY: top }],
            }}
          >
            {SAMPLE}
          </Text>
        ))}
      <Text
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
        {SAMPLE}
      </Text>
    </>
  )
}

/** A line over the brightest picture and the darkest, as on the site. */
function CaptionPreview({ look }: { look: SubtitleAppearance }) {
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
          <CaptionLine look={look} />
        </View>
      </View>
    </View>
  )
}
