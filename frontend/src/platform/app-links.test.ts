import { describe, expect, it } from 'vite-plus/test'
import { serveAssetLinks } from './app-links'

// Verified App Links (#2756, map #2752): Android asks the site which apps
// may open its links, at /.well-known/assetlinks.json, and opens a link to
// finder.temestudo.cloud in the Finder app only when the APK's signing
// certificate is on the list.

// The release key's certificate, as `apksigner verify --print-certs` gives it
// for the published Finder.apk.
const RELEASE =
  '7B:FA:D1:18:2B:70:DE:DB:9A:68:4B:F8:95:36:7A:81:82:ED:AD:F7:2C:A2:E5:01:A9:33:2D:D7:35:FB:2B:03'

describe('the site tells Android which app opens its links', () => {
  it('serves the Finder app with the release certificate, as JSON', async () => {
    const response = serveAssetLinks({})
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(await response.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'cloud.temestudo.finder',
          sha256_cert_fingerprints: [RELEASE],
        },
      },
    ])
  })

  it('adds the certificates the deploy names, in any spelling, once each', async () => {
    const response = serveAssetLinks({
      FILMES_APP_CERTIFICATES: ` ${RELEASE.toLowerCase()}, aa:bb , 0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9,`,
    })
    const [statement] = (await response.json()) as [
      { target: { sha256_cert_fingerprints: string[] } },
    ]
    expect(statement.target.sha256_cert_fingerprints).toEqual([
      RELEASE,
      '0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9',
    ])
  })
})
