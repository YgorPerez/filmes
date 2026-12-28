// What a deploy takes from its environment and leaves on the VPS: app.env,
// the keys and the clone of filmes-dados, against the fake VPS
// (`fake-vps.ts`). The deploy itself is in `vps.test.ts`.
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { dataRepoFrom, targetFrom } from './vps.ts'
import {
  aDataRemote,
  aVps,
  KEY,
  NO_BASH,
  SHA_1,
  SHA_2,
  SHA_3,
} from './vps-test-kit.ts'

describe.skipIf(NO_BASH)('the app address on the VPS (#1807)', () => {
  it('each deploy pins APP_ORIGIN to the Finder, replacing the old one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.vps.run(
      "sed -i 's|^APP_ORIGIN=.*|APP_ORIGIN=https://cinema.temestudo.cloud|' app.env\necho GOOGLE_CLIENT_ID=x >> app.env\n",
    )

    vps.publish(SHA_2)

    const appEnv = vps.read(join(vps.paths.folder, 'app.env')) ?? ''
    expect(appEnv.match(/^APP_ORIGIN=.*$/gm)).toEqual([
      'APP_ORIGIN=https://finder.temestudo.cloud',
    ])
    expect(appEnv).toContain('GOOGLE_CLIENT_ID=x\n')
    expect(vps.envFile('filmes-app')).toContain(
      'APP_ORIGIN=https://finder.temestudo.cloud\n',
    )
  })

  it('gives the app the key of its source maps, keeps it, and refuses one that is none without showing it', () => {
    const vps = aVps()
    const sourceMaps = 'k'.repeat(40)
    vps.publish(SHA_1, undefined, { sourceMaps })
    vps.publish(SHA_2)
    expect(vps.envFile('filmes-app')).toContain(
      `FILMES_SOURCE_MAPS_KEY=${sourceMaps}\n`,
    )
    expect(vps.log.join('\n')).not.toContain(sourceMaps)
    const wrong = "x'; echo"
    expect(() => vps.publish(SHA_3, undefined, { sourceMaps: wrong })).toThrow(
      /^(?!.*echo).*FILMES_SOURCE_MAPS_KEY/,
    )
  })
})

describe.skipIf(NO_BASH)('filmes-dados on the VPS', () => {
  it('writes the key for the container only, clones once and sets app.env', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths

    vps.publish(SHA_1, { remote, key: KEY })

    expect(vps.read(join(data, 'filmes-dados.key'))).toBe(KEY)
    expect(statSync(join(data, 'filmes-dados.key')).mode & 0o777).toBe(0o600)
    expect(vps.read(join(data, 'filmes-dados', '.git', 'HEAD'))).not.toBeNull()
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `APP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_TV_CODES=/data/tv-codes.sqlite\nFILMES_FAILURE_REPORTS=on\nFILMES_TORRENTIO_URL=https://torrentio.test/options=a%7Cb/\nFILMES_BRAZUCA_URL=https://brazuca.test/\nFILMES_MEDIAFUSION_PUBLIC_URL=https://mediafusion.test/public/\nFILMES_COMET_URL=http://filmes-comet:8000/\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\n`,
    )
    expect(vps.calls()).toContain(`chown -R 1000:1000 ${data}/filmes-dados`)
    expect(statSync(join(data, 'backups')).isDirectory()).toBe(true)
  })

  it('keeps the clone and the other lines of app.env on the next deploy', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths
    vps.publish(SHA_1, { remote, key: KEY })
    vps.vps.run(
      `echo pending > ${data}/filmes-dados/unpushed.md\necho OTHER=1 >> app.env\n`,
    )

    vps.publish(SHA_2, { remote, key: KEY })
    vps.publish(SHA_3)

    expect(vps.read(join(data, 'filmes-dados', 'unpushed.md'))).toBe(
      'pending\n',
    )
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `OTHER=1\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\nAPP_ORIGIN=https://finder.temestudo.cloud\nFILMES_USERS_DB=/data/users.sqlite\nFILMES_TV_CODES=/data/tv-codes.sqlite\nFILMES_FAILURE_REPORTS=on\nFILMES_TORRENTIO_URL=https://torrentio.test/options=a%7Cb/\nFILMES_BRAZUCA_URL=https://brazuca.test/\nFILMES_MEDIAFUSION_PUBLIC_URL=https://mediafusion.test/public/\nFILMES_COMET_URL=http://filmes-comet:8000/\n`,
    )
  })

  it('refuses a remote or a key that would break the script, without showing it', () => {
    const vps = aVps()

    expect(() =>
      vps.publish(SHA_1, { remote: "x'; rm -rf /", key: KEY }),
    ).toThrow('FILMES_DATA_REMOTE is not a git URL.')
    expect(() =>
      vps.publish(SHA_1, {
        remote: 'git@github.com:o/r.git',
        key: 'x\nFILMES_DATA_KEY\n',
      }),
    ).toThrow('FILMES_DATA_DEPLOY_KEY is not a private key.')
  })
})

describe('filmes-dados from the environment', () => {
  it('both or neither, and the message names the variable only', () => {
    expect(dataRepoFrom({})).toBeUndefined()
    expect(
      dataRepoFrom({ FILMES_DATA_REMOTE: '', FILMES_DATA_DEPLOY_KEY: '' }),
    ).toBeUndefined()
    expect(dataRepoFrom({ FILMES_DATA_DEPLOY_KEY: KEY })).toBe(
      'FILMES_DATA_REMOTE is missing (FILMES_DATA_DEPLOY_KEY is set).',
    )
    expect(dataRepoFrom({ FILMES_DATA_REMOTE: 'r' })).toBe(
      'FILMES_DATA_DEPLOY_KEY is missing (FILMES_DATA_REMOTE is set).',
    )
    expect(
      dataRepoFrom({
        FILMES_DATA_REMOTE: 'git@github.com:o/r.git',
        FILMES_DATA_DEPLOY_KEY: KEY.replaceAll('\n', '\r\n'),
      }),
    ).toEqual({ remote: 'git@github.com:o/r.git', key: KEY })
  })
})

describe('the VPS from the environment', () => {
  it('defaults to root on port 22', () => {
    expect(targetFrom({ VPS_HOST: '203.0.113.7' })).toEqual({
      host: '203.0.113.7',
      user: 'root',
      port: '22',
      key: undefined,
    })
  })

  it('an empty user or port, as an unset GitHub secret arrives, also defaults', () => {
    expect(
      targetFrom({ VPS_HOST: '203.0.113.7', VPS_USER: '', VPS_PORT: '' }),
    ).toEqual({ host: '203.0.113.7', user: 'root', port: '22', key: undefined })
  })

  it('names the variable that is wrong, never its value', () => {
    expect(targetFrom({})).toBe('VPS_HOST is missing.')
    expect(targetFrom({ VPS_HOST: 'a b' })).toBe('VPS_HOST is not a host name.')
    expect(targetFrom({ VPS_HOST: 'h', VPS_USER: 'r;t' })).toBe(
      'VPS_USER is not a user name.',
    )
    expect(targetFrom({ VPS_HOST: 'h', VPS_PORT: '2x' })).toBe(
      'VPS_PORT is not a port.',
    )
  })
})
