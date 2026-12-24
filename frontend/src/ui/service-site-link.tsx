// A link to a third-party service's own site from the Casa page (#2131):
// where to sign up or find the key. It opens in a new tab, so the form
// the Dono is filling stays as it is.
import { AppLink } from './ds/button'

export function ServiceSiteLink({
  site,
}: {
  site: { label: string; url: string }
}) {
  return (
    <AppLink
      href={site.url}
      target="_blank"
      rel="noreferrer"
      className="flex min-h-control items-center self-start text-caption text-fg underline underline-offset-3"
    >
      {site.label}
    </AppLink>
  )
}
