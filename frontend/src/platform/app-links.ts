import { APP_PACKAGE, RELEASE_CERTIFICATES } from '@filmes/finder/app-links'

// Verified App Links (#2756, map #2752): the Digital Asset Links file that
// lets Android open the site's links in the Finder app. The release
// certificate comes with the app package; `FILMES_APP_CERTIFICATES` adds
// others (a comma-separated list, in hex with or without colons), such as a
// new key while the old one is still installed: a line in the VPS's
// `app.env`, which every deploy keeps.

const HEX = /^[0-9A-F]{64}$/

/** A certificate's SHA-256 as Android writes it, or none when it is not one. */
function fingerprint(text: string) {
  const hex = text.replaceAll(':', '').trim().toUpperCase()
  return HEX.test(hex) ? hex.replaceAll(/..(?!$)/g, '$&:') : null
}

export function serveAssetLinks(env: { FILMES_APP_CERTIFICATES?: string }) {
  const certificates = [
    ...new Set(
      [
        ...RELEASE_CERTIFICATES,
        ...(env.FILMES_APP_CERTIFICATES ?? '').split(','),
      ]
        .map(fingerprint)
        .filter((value) => value !== null),
    ),
  ]
  return Response.json(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: APP_PACKAGE,
          sha256_cert_fingerprints: certificates,
        },
      },
    ],
    { headers: { 'cache-control': 'public, max-age=3600' } },
  )
}
