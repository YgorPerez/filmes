// What the browser is asked for (#3116): the answers of Real-Debrid's links
// become readable by the Finder's page, and by no other page. No script runs
// in the background and none reads a page.

/** Where the extension works: the page that plays, and who has the links. */
export type Reach = { site: string; links: string; origins: string[] }

export const PRODUCTION: Reach = {
  site: 'finder.temestudo.cloud',
  links: 'real-debrid.com',
  origins: ['https://finder.temestudo.cloud/*', 'https://*.real-debrid.com/*'],
}

export const manifest = ({ origins }: Reach, version: string) => ({
  manifest_version: 3,
  name: 'Finder: áudio original',
  description:
    'Deixa o site do Finder ler os links do seu Real-Debrid, para o áudio original tocar no navegador.',
  version,
  // `initiatorDomains` and `requestDomains` in the rules.
  minimum_chrome_version: '101',
  icons: { 128: 'icon-128.png' },
  permissions: ['declarativeNetRequestWithHostAccess'],
  host_permissions: origins,
  declarative_net_request: {
    rule_resources: [{ id: 'links', enabled: true, path: 'rules.json' }],
  },
  content_scripts: [
    {
      matches: origins.slice(0, 1),
      js: ['presence.js'],
      run_at: 'document_start',
    },
  ],
})

const set = (header: string, value: string) => ({
  header,
  operation: 'set',
  value,
})

export const rules = ({ site, links }: Reach) => [
  {
    id: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: [
        set('access-control-allow-origin', '*'),
        set(
          'access-control-expose-headers',
          'content-range, content-length, accept-ranges',
        ),
      ],
    },
    condition: {
      initiatorDomains: [site],
      requestDomains: [links],
      resourceTypes: ['xmlhttprequest'],
    },
  },
]
