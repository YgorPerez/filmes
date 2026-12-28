// Someone's portrait (#4525), on the phone and the TV: a large photo over her
// name and what she did, or her initials where the photo does not come. A way
// to her page when she has one. The site's is `frontend/src/ui/ds/person-portrait.tsx`.
import { useState, type ReactNode } from 'react'
import { PixelRatio, Text, View } from 'react-native'
import { Choice } from './access'
import { Image } from './image'
import { ReadingRow } from './page-parts'
import { portraitPhoto, PORTRAIT_RATIO } from './portrait'
import { initialsOf } from './words'

type Named = {
  name: string
  /** Under the name: her roles. */
  detail: string
  television: boolean
  /** The TV's focus lands on her. */
  preferred?: boolean
  /** Opens her page; without it, the portrait is only read. */
  onPress?: () => void
}

/** The card of a person, as wide as `width`, focus ring and all. */
function PersonCard({
  name,
  detail,
  television,
  preferred,
  onPress,
  width,
  children,
}: Named & { width: number; children: ReactNode }) {
  const spoken = `${name}, ${detail}`
  return (
    <View style={{ width }}>
      {onPress ? (
        <Choice
          card
          width={width}
          preferred={preferred}
          accessibilityLabel={spoken}
          accessibilityHint="Abrir a página"
          onPress={onPress}
        >
          {children}
        </Choice>
      ) : (
        <ReadingRow
          television={television}
          preferred={preferred}
          accessibilityLabel={spoken}
          className="p-[3px]"
        >
          {children}
        </ReadingRow>
      )}
    </View>
  )
}

export function PersonPortrait({
  photo,
  ...person
}: Named & { photo?: string; width: number }) {
  const { name, detail, width, onPress } = person
  const [broken, setBroken] = useState<string>()
  // The card's ring and the room inside it.
  const inner = width - 12
  return (
    <PersonCard {...person}>
      <View className="gap-1.5" style={{ width: inner }}>
        <View
          className="items-center justify-center overflow-hidden rounded-md border border-line bg-sunken"
          style={{ width: inner, height: Math.ceil(inner / PORTRAIT_RATIO) }}
        >
          {photo && broken !== photo ? (
            <Image
              source={{
                uri: portraitPhoto(
                  photo,
                  PixelRatio.getPixelSizeForLayoutSize(inner),
                ),
              }}
              // Read at the size it is shown: a grid holds dozens.
              resizeMethod="resize"
              className="size-full"
              onError={() => setBroken(photo)}
            />
          ) : (
            <Text className="text-title-m text-fg-2">{initialsOf(name)}</Text>
          )}
        </View>
        <PersonWords name={name} detail={detail} links={!!onPress} />
      </View>
    </PersonCard>
  )
}

/** Someone with no photo, in the compact list after the portraits. */
export const PersonName = (person: Named & { width: number }) => (
  <PersonCard {...person}>
    <PersonWords {...person} links={!!person.onPress} plain />
  </PersonCard>
)

const PersonWords = ({
  name,
  detail,
  links,
  plain = false,
}: Pick<Named, 'name' | 'detail'> & { links: boolean; plain?: boolean }) => (
  <View>
    <Text
      className={`${plain ? 'text-body-m' : 'text-control-s'} ${links ? 'text-brand-ink' : 'text-fg'}`}
    >
      {name}
    </Text>
    <Text className="text-caption text-fg-2">{detail}</Text>
  </View>
)
