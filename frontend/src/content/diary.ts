import { createServerFn } from '@tanstack/react-start'
import { diaryPage } from './diary-form'
import { ownerMiddleware, requireOwner } from './owner'

/** What the Diário page (`DIARY_PATH`) lists: the logged-in Dono's
 * entries on one page, newest first (`myDiaryPage`), or null when the
 * engine cannot run. A request with no Dono is refused: the page gate does
 * not protect a server function. */
export const readMyDiary = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { page } = (value ?? {}) as Record<string, unknown>
    return { page: diaryPage(page) ?? 1 }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appMyDiary } = await import('#/platform/diary')
    return appMyDiary(context.owner, data.page)
  })
