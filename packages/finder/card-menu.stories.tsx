import { View } from 'react-native'
import { CardMenu, TitleCard } from './cinema'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'

// The ⋯ of a title card (#1973): on the phone it sits on the poster, on
// the TV beside it; open, it offers the details, what plays and Fechar.

export default { title: 'Screens/CardMenu', decorators: [framed] }

const [film] = FILMS
const press = () => undefined

function Card({ onTv }: { onTv: boolean }) {
  return (
    <View className="p-4" style={{ width: onTv ? 212 : 176 }}>
      <View>
        <TitleCard film={film} tv={onTv} />
        {!onTv && (
          <CardMenu
            film={film}
            row="para-voce"
            tv={false}
            select={press}
            resume={press}
          />
        )}
      </View>
      {onTv && (
        <CardMenu
          film={film}
          row="para-voce"
          tv
          select={press}
          resume={press}
        />
      )}
    </View>
  )
}

/** The menu, open: its trigger pressed as a person presses it. A press
 * is a discrete event, so React has drawn the menu when the click returns. */
async function open({
  canvas,
  userEvent,
}: {
  canvas: { getByLabelText: (text: string) => HTMLElement }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}) {
  await userEvent.click(canvas.getByLabelText('Opções: ' + film.title))
  if (!document.body.textContent?.includes('Ver detalhes'))
    throw new Error('The menu did not open')
}

export const Phone = { ...phone, render: () => <Card onTv={false} /> }

export const PhoneOpen = {
  ...phone,
  render: () => <Card onTv={false} />,
  play: open,
}

export const TV = { ...tv, render: () => <Card onTv /> }

export const TVOpen = { ...tv, render: () => <Card onTv />, play: open }
