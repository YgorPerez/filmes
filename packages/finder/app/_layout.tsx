import { Slot } from 'expo-router'
import { FinderApp } from '../index'
// Asks the site for a signed update when the app comes back (#2757).
import '../update-check'

// The root layout (#2755): the app, its shell and the PortalHost of React
// Native Reusables (palette.tsx), over the route tree of the site's paths.
export default function RootLayout() {
  return <FinderApp routes={<Slot />} />
}
