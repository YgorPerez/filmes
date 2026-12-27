import { useEffect } from 'react'
import { Text } from 'react-native'
import { label } from './access'
import { ReadingRow } from './page-parts'
import {
  columnLine,
  goIn,
  opensBeside,
  remoteInside,
  remoteOnLine,
  waits,
} from './story-columns'
import { framed } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { goBack, remote, ShownPage } from './story-title-list'
import { TvColumns } from './tv-columns'

// The TV's two columns (#3966): lines at the left, and what the remote rests
// on at the right. The sections of a title stand in them (`filme.stories.tsx`).

export default {
  title: 'Screens/TV columns',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const LINES = Array.from({ length: 30 }, (_, at) => ({
  key: at + 1,
  name: `Temporada ${at + 1}`,
  detail: '12 episódios',
}))

/** The lines whose content was drawn, in order. */
const drawn: number[] = []
const left = { times: 0 }

function Content({ line }: { line: number }) {
  useEffect(() => void drawn.push(line), [line])
  return ['um', 'dois', 'três'].map((name) => (
    <ReadingRow key={name}>
      <Text className={label}>{`Parte ${name} da ${line}`}</Text>
    </ReadingRow>
  ))
}

const Columns = ({ answered = true }: { answered?: boolean }) => (
  <ScreenFrame television tab="today" scrolls={false}>
    <ShownPage />
    <TvColumns
      title="Vila Serena"
      lines={LINES}
      opening={2}
      leave={() => {
        left.times += 1
      }}
    >
      {(line) => (answered || line === 2) && <Content line={line} />}
    </TvColumns>
  </ScreenFrame>
)

const nameOf = (line: number) => `Temporada ${line}, 12 episódios`

const start = async () => {
  drawn.length = 0
  left.times = 0
  await remoteOnLine(nameOf(2))
  await opensBeside(nameOf(2), 'Parte um da 2')
}

/** She passes over lines and only the one she rests on is drawn, with no OK.
 * Right goes in, Back comes out to the line, and Back again leaves. */
export const TV = {
  ...remote,
  render: () => <Columns />,
  play: async () => {
    await remoteOnLine(nameOf(2))
    await opensBeside(nameOf(2), 'Parte um da 2')
    drawn.length = 0
    left.times = 0
    for (const line of [3, 4, 5, 6]) columnLine(nameOf(line)).focus()
    // Until it opens, Right does not go into another line's.
    if (!columnLine(nameOf(6)).closest('[data-trap-right="true"]'))
      throw new Error('Right goes into what is not of the line')
    await opensBeside(nameOf(6), 'Parte um da 6')
    if (drawn.join() !== '6') throw new Error('Drawn: ' + drawn.join())
    if (columnLine(nameOf(6)).closest('[data-trap-right="true"]'))
      throw new Error('Right does not go in')
    await remoteOnLine(nameOf(6))
    goIn()
    await remoteInside()
    goBack()
    await remoteOnLine(nameOf(6))
    if (left.times) throw new Error('Back left from the right column')
    goBack()
    if (left.times !== 1) throw new Error('Back does not leave')
  },
}

/** OK does not wait for the rest, and goes in. */
export const TVPressed = {
  ...remote,
  render: () => <Columns />,
  play: async ({
    userEvent,
  }: {
    userEvent: { keyboard: (keys: string) => Promise<void> }
  }) => {
    await start()
    columnLine(nameOf(3)).focus()
    await userEvent.keyboard('{Enter}')
    await opensBeside(nameOf(3), 'Parte um da 3')
    await remoteInside()
  },
}

/** A slow answer has its shape in the right column alone: the lines stay, with
 * the remote on hers, and Right has nowhere to go. */
export const TVWaiting = {
  ...remote,
  render: () => <Columns answered={false} />,
  play: async () => {
    await start()
    columnLine(nameOf(3)).focus()
    await waits()
    goIn()
    await remoteOnLine(nameOf(3))
    columnLine(nameOf(2)).focus()
    await opensBeside(nameOf(2), 'Parte um da 2')
  },
}
