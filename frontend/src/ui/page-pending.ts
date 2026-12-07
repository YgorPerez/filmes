import { createElement } from 'react'
import { PageSkeleton, type PageShape } from './page-skeleton'

/** `pendingComponent` of a route that looks like `shape`. */
export const pendingShape = (shape: PageShape) =>
  function PendingPage() {
    return createElement(PageSkeleton, { shape })
  }
