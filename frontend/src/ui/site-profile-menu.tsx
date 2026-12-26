import { ProfileMenu } from './ds/profile-menu'
import { siteMenu, type Watcher } from './site-menu'

/** Her face at the end of the bar (`site-menu.ts`). */
export function SiteProfileMenu({ owner }: { owner: Watcher }) {
  return <ProfileMenu {...siteMenu(owner)} />
}
