import { FinderApp } from '../index'
import { PageStack } from '../route-page'
import { NewestFirst } from '../newest-first'

// The root layout (#2755): the app, what opens over her pages and the
// PortalHost of React Native Reusables (palette.tsx), over the route tree of
// the site's paths; the pages outside her shell sit here, the shell's in
// (abas).
export default function RootLayout() {
  return (
    <NewestFirst>
      <FinderApp>
        <PageStack />
      </FinderApp>
    </NewestFirst>
  )
}
