/** A picture the APK carries (`frontend/scripts/finder-assets.ts`). */
export const asset = (name: string) => ({ uri: 'asset:/' + name + '.png' })

/** TMDB's poster at the width the hero needs: a card's is 185px wide. */
export const large = (poster: string) =>
  poster.replace(
    /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+\//,
    (_, host: string) => host + 'w780/',
  )
