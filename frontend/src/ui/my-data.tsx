import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { MY_DATA_ZIP } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { Panel } from './ds/panel'
import { MY_DATA } from './my-data.copy'

/** Meu gosto's "Baixar meus dados" (#605): the ZIP of her Conta, which
 * `/meus-dados.zip` builds on the spot; `children` go under it (the
 * restore, #642). */
export function MyDataDownload({ children }: { children?: ReactNode }) {
  return (
    <Panel id="meus-dados" title={MY_DATA.title} lead={MY_DATA.lead}>
      <div className="flex flex-wrap items-center gap-xs">
        <AppLink
          href={MY_DATA_ZIP}
          download
          className={buttonClass({ variant: 'secondary' })}
        >
          {MY_DATA.download}
        </AppLink>
      </div>
      {children}
    </Panel>
  )
}
