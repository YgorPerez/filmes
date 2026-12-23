import { useEffect, useState } from 'react'
import { receiveConnection } from './connection'
import { NotOpened, WaysOut } from './not-opened'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'

// The page that did not open (#2723, #3170), app-only and with no path of
// its own: it stands over the page she was on, in her shell when she is in
// it. One way out, or, with no connection, her Downloads until it returns.

export default {
  title: 'Screens/Erro',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Erro({
  television,
  online = true,
}: {
  television: boolean
  online?: boolean
}) {
  useState(() => receiveConnection(() => online))
  // The next story finds the connection back.
  useEffect(() => () => receiveConnection(() => true), [])
  return (
    <ScreenFrame television={television} tab="today">
      <WaysOut value={{ home: press, downloads: press }}>
        <NotOpened again={press} />
      </WaysOut>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Erro television={false} /> }

export const TV = { ...tv, render: () => <Erro television /> }

export const PhoneOffline = {
  ...phone,
  render: () => <Erro television={false} online={false} />,
}

export const TVOffline = {
  ...tv,
  render: () => <Erro television online={false} />,
}
