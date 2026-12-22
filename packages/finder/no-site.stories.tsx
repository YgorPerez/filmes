import { SiteQrScreen } from './site-links'
import { ScreenFrame } from './story-screen'
import { framed, tv } from './story-rooms'
import { siteQr } from './story-you'

// No celular on the TV (#2723): a QR of each admin page of the site, for the
// phone that reads it. TV only: the phone has no page here, Sua Conta lists
// the same pages under "No site" and opens them in the browser.

export default {
  title: 'Screens/NoSite',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television center>
      <SiteQrScreen qr={siteQr} back={() => undefined} />
    </ScreenFrame>
  ),
}
