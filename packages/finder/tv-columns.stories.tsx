import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { Choice, label } from './access'
import { ReadingRow } from './page-parts'
import {
  columnLine,
  comesInTo,
  goIn,
  opensBeside,
  remoteInside,
  remoteOnLine,
  waits,
} from './story-columns'
import { framed } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { onScreen } from './story-fit'
import { settles } from './story-press'
import { goBack, remote, remoteOn, ShownPage } from './story-title-list'
import { TvColumns } from './tv-columns'
import { useColumnEntry } from './use-landing'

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

function Columns({ answered = true }: { answered?: boolean }) {
  const [open, choose] = useState(2)
  return (
    <ScreenFrame television tab="today" scrolls={false}>
      <ShownPage />
      <TvColumns
        title="Vila Serena"
        lines={LINES}
        open={open}
        choose={choose}
        leave={() => {
          left.times += 1
        }}
      >
        {(line) => (answered || line === 2) && <Content line={line} />}
      </TvColumns>
    </ScreenFrame>
  )
}

/** Three pieces, whose second one is where the remote comes in, and one that
 * goes on to the next line by itself. */
function Entered({
  line,
  lands,
  onward,
}: {
  line: number
  lands: boolean
  onward: () => void
}) {
  const second = useColumnEntry(true)
  return (
    <>
      <Choice onPress={onward}>
        <Text className={label}>{`Seguir da ${line}`}</Text>
      </Choice>
      <Choice ref={second} preferred={lands} onPress={onward}>
        <Text className={label}>{`Entrada da ${line}`}</Text>
      </Choice>
      <Choice onPress={onward}>
        <Text className={label}>{`Final da ${line}`}</Text>
      </Choice>
    </>
  )
}

/** They open on the 25th, with the remote already in its content. */
function Inside() {
  const [open, choose] = useState(25)
  return (
    <ScreenFrame television tab="today" scrolls={false}>
      <ShownPage />
      <TvColumns
        title="Vila Serena"
        lines={LINES}
        open={open}
        choose={choose}
        startsInside
        leave={() => {
          left.times += 1
        }}
      >
        {(line) => (
          <Entered
            line={line}
            lands={line === 25}
            onward={() => choose(line + 1)}
          />
        )}
      </TvColumns>
    </ScreenFrame>
  )
}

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

/** It may open on a piece of the content: the line is in sight, and Back comes
 * to it before it leaves. */
export const TVInside = {
  ...remote,
  render: () => <Inside />,
  play: async () => {
    left.times = 0
    await remoteOn('Entrada da 25')
    await opensBeside(nameOf(25), 'Entrada da 25')
    await settles(() => onScreen([columnLine(nameOf(25))]))
    goBack()
    await remoteOnLine(nameOf(25))
    if (left.times) throw new Error('Back left from the right column')
    goBack()
    if (left.times !== 1) throw new Error('Back does not leave')
  },
}

/** Right comes in by the piece the content names, once: after that, by the one
 * she was on, which Android keeps. */
export const TVEntered = {
  ...remote,
  render: () => <Inside />,
  play: async () => {
    await remoteOn('Entrada da 25')
    goBack()
    await remoteOnLine(nameOf(25))
    columnLine(nameOf(24)).focus()
    await opensBeside(nameOf(24), 'Entrada da 24')
    await comesInTo('Entrada da 24')
    goIn()
    await remoteOn('Entrada da 24')
    await comesInTo(undefined)
    const last = [
      ...document.querySelectorAll<HTMLElement>('[role=button]'),
    ].find((piece) => piece.textContent === 'Final da 24')
    last!.focus()
    goBack()
    await remoteOnLine(nameOf(24))
    goIn()
    await remoteOn('Final da 24')
  },
}

/** What she pressed in the content opened another line: the remote goes on in
 * it, and Back comes to its line. */
export const TVGoesOn = {
  ...remote,
  render: () => <Inside />,
  play: async ({
    userEvent,
  }: {
    userEvent: { click: (piece: Element) => Promise<void> }
  }) => {
    await remoteOn('Entrada da 25')
    await userEvent.click(document.activeElement!)
    await opensBeside(nameOf(26), 'Entrada da 26')
    await remoteOn('Entrada da 26')
    await settles(() => onScreen([columnLine(nameOf(26))]))
    goBack()
    await remoteOnLine(nameOf(26))
  },
}
