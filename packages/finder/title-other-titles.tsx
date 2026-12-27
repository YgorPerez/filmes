// "Outros títulos" on the phone (#3815), as the site's: a rail of the first
// names the title has in other countries, and in the sheet of "Ver tudo" each
// over the countries that use it. The TV has none.
import { Text, View } from 'react-native'
import { countriesLine, OTHER_TITLES, type OtherTitle } from './other-titles'
import {
  PreviewCard,
  PreviewSection,
  TextCard,
  useTextCard,
} from './preview-section'
import { FEW_CARDS } from './preview-words'

export type OtherTitlesClient = {
  otherTitles(person: string, film: string): Promise<readonly OtherTitle[]>
}

export const OtherTitles = ({
  client,
  person,
  film,
}: {
  client: OtherTitlesClient
  person: string
  film: string
}) => (
  <PreviewSection
    name={`titles ${film}`}
    words={OTHER_TITLES}
    read={() => client.otherTitles(person, film)}
    card={useTextCard()}
    television={false}
    sheet={(titles) => <Titles titles={titles} />}
  >
    {(titles) =>
      titles.slice(0, FEW_CARDS).map((other) => (
        <PreviewCard
          key={other.title}
          accessibilityLabel={`${other.title}, ${countriesLine(other)}`}
        >
          <TextCard name={other.title} detail={countriesLine(other)} />
        </PreviewCard>
      ))
    }
  </PreviewSection>
)

const Titles = ({ titles }: { titles: readonly OtherTitle[] }) => (
  <View>
    {titles.map((other) => (
      <View
        key={other.title}
        accessible
        // Each as wide as its words: a title in Arabic reads from the
        // right, and starts where the others do.
        className="items-start border-b border-line py-2"
      >
        {/* React Native has no way to tell TalkBack its language. */}
        <Text className="text-body-m text-fg">{other.title}</Text>
        <Text className="text-caption text-fg-2">{countriesLine(other)}</Text>
      </View>
    ))}
  </View>
)
