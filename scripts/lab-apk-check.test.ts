import { expect, it } from 'vite-plus/test'
import { checkLabApk, type LabEvidence } from './lab-apk-check.ts'

// As aapt and apksigner 36.0.0 say them of an APK signed with
// `packages/finder/lab/lab.keystore`, whose digest keytool gave.
const LAB_SIGNER =
  'e13b033881c2d533a468a9679b06f3bb4bc65c8f7b78fb2e78266f5915c60427'
const badging = `package: name='cloud.temestudo.finder.lab' versionCode='1' versionName='1.2.0' platformBuildVersionName='16'
sdkVersion:'24'
targetSdkVersion:'36'
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.ACCESS_NETWORK_STATE'
application: label='Finder' icon=''
`
const signers = `Signer #1 certificate DN: CN=Finder lab, O=not a release key
Signer #1 certificate SHA-256 digest: ${LAB_SIGNER}
Signer #1 certificate SHA-1 digest: dbd8d6aa737bbeffd9959d67a54138e37fa74ec5
`
const updates = (enabled: string) => `    E: application (line=4)
      E: meta-data (line=4)
        A: android:name(0x01010003)="expo.modules.updates.ENABLED" (Raw: "expo.modules.updates.ENABLED")
        A: android:value(0x01010024)=(type 0x12)${enabled}
`
const lab: LabEvidence = { badging, signers, manifest: updates('0x0') }

it('accepts the lab app', () => {
  expect(checkLabApk(lab)).toEqual([])
})

it('refuses the package of the official app, and of the debug and fixture builds', () => {
  for (const name of ['', '.debug', '.fixture', '.lab.other'])
    expect(
      checkLabApk({
        ...lab,
        badging: badging.replace('.finder.lab', `.finder${name}`),
      }),
    ).toEqual([
      `package cloud.temestudo.finder${name}, not cloud.temestudo.finder.lab`,
    ])
})

it('refuses a build that can be debugged', () => {
  expect(
    checkLabApk({ ...lab, badging: `${badging}application-debuggable\n` }),
  ).toEqual(['debuggable'])
})

it('refuses another signature, one more signature and no signature', () => {
  const other = signers
    .replaceAll('#1', '#2')
    .replace(LAB_SIGNER, 'a'.repeat(64))
  for (const said of [other, signers + other, ''])
    expect(checkLabApk({ ...lab, signers: said })).toEqual([
      'not signed with the lab key alone',
    ])
})

it('names each network permission that is missing', () => {
  const without = (name: string) =>
    badging.replace(`uses-permission: name='android.permission.${name}'\n`, '')
  for (const name of ['INTERNET', 'ACCESS_NETWORK_STATE'])
    expect(checkLabApk({ ...lab, badging: without(name) })).toEqual([
      `no permission android.permission.${name}`,
    ])
})

it('refuses a version of its own, which could not be replaced by an older one', () => {
  expect(
    checkLabApk({
      ...lab,
      badging: badging.replace("versionCode='1'", "versionCode='1160'"),
    }),
  ).toEqual(['version code 1160, not 1'])
})

it('refuses an app that takes updates, or does not say', () => {
  for (const manifest of [updates('0xffffffff'), ''])
    expect(checkLabApk({ ...lab, manifest })).toEqual(['takes updates'])
})

it('says all that is wrong at once, and accepts nothing it could not read', () => {
  expect(checkLabApk({ badging: '', signers: '', manifest: '' })).toEqual([
    'package unknown, not cloud.temestudo.finder.lab',
    'version code unknown, not 1',
    'not signed with the lab key alone',
    'no permission android.permission.INTERNET',
    'no permission android.permission.ACCESS_NETWORK_STATE',
    'takes updates',
  ])
})
