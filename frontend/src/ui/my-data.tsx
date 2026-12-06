import type { ReactNode } from 'react'
import { MY_DATA_ZIP } from '#/content/paths'
import { buttonVariants } from './kit/button-variants'
import { Slip } from './kit/slip'
import { MY_DATA } from './my-data.copy'

/** Meu gosto's "Baixar meus dados" (#605): the ZIP of her Conta, which
 * `/meus-dados.zip` builds on the spot; `children` go under it (the
 * restore, #642). */
export function MyDataDownload({ children }: { children?: ReactNode }) {
  return (
    <Slip id="meus-dados" title={MY_DATA.title} lead={MY_DATA.lead}>
      <div className="flex flex-wrap items-center gap-xs">
        <a
          href={MY_DATA_ZIP}
          download
          className={buttonVariants({ variant: 'option' })}
        >
          {MY_DATA.download}
        </a>
      </div>
      {children}
    </Slip>
  )
}
