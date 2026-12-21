import { createServerFn } from '@tanstack/react-start'

export const readSeason = createServerFn({ method: 'GET' })
  .validator((input: { show: string; season: number }) => {
    if (
      typeof input.show !== 'string' ||
      !/^tt[0-9]+$/u.test(input.show) ||
      !Number.isSafeInteger(input.season)
    )
      throw new Error('Invalid season')
    return input
  })
  .handler(async ({ data }) => {
    const { appSeasonPreviews } = await import('#/platform/film-page')
    return appSeasonPreviews(data.show, data.season)
  })
