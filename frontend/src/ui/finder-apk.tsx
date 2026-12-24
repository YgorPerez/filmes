import type { MouseEventHandler, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { buttonClass } from './ds/button-class'

/** The stable Finder for Android, served by this site. */
const STABLE_APK = '/android/estavel/Finder.apk'

/** Whether the stable APK is there to download now: a HEAD that answers the
 * APK's own type and a size, never a redirect or an error page. */
export function useStableApk() {
  return useQuery({
    queryKey: [STABLE_APK],
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const response = await fetch(STABLE_APK, {
        method: 'HEAD',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      }).catch(() => null)
      return (
        response?.status === 200 &&
        response.headers.get('content-type')?.split(';')[0] ===
          'application/vnd.android.package-archive' &&
        Number(response.headers.get('content-length')) > 0
      )
    },
  })
}

/** The download link of the stable APK, for every screen that offers it. */
export function ApkLink({
  children,
  onClick,
  className = buttonClass({ variant: 'secondary' }),
}: {
  children: ReactNode
  onClick?: MouseEventHandler<HTMLAnchorElement>
  /** A row's own look, in place of the button's. */
  className?: string
}) {
  return (
    <a href={STABLE_APK} download className={className} onClick={onClick}>
      {children}
    </a>
  )
}

/** After the download (#3198): the installed app, which opens on "Continuar
 * com a minha Conta" while she is not in. The link carries nothing of hers. */
export const OpenInstalled = () => (
  <p className="text-center text-body-m text-fg-2">
    Já instalou?{' '}
    <a href="finder://conectado" className={buttonClass({ variant: 'quiet' })}>
      Abrir o Finder
    </a>
  </p>
)
