// The app's updates, in one state for Você and Sobre o Finder (#2945): the
// JavaScript that expo-updates downloaded (#2757) and the APK of its channel.
import * as Updates from 'expo-updates'
import { useSyncExternalStore } from 'react'
import { UPDATE_BLOCKED } from './about-words'
import { network } from './app-device'
import { toast } from './toast'

/** What the native side knows of the APK (`AppUpdates` in Updates.kt). */
type Apk = {
  code: number
  name: string
  /** It takes the test versions too. */
  test: boolean
  /** Nothing would be lost by leaving the app now. */
  safe: boolean
  /** The newer version its channel has. */
  waiting: string | null
}

let apk: Apk | undefined
const listeners = new Set<() => void>()

function listen(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

async function read(
  action: 'estado' | 'verificar' | 'canal',
  more?: { test: boolean },
) {
  const next = (await network('atualizacao', { action, ...more })) as Apk
  apk = next
  for (const listener of listeners) listener()
  return next
}

/** Asks for the APK; without network, what the last check found stays. */
export async function checkApk() {
  await read('verificar').catch(async (failure: unknown) => {
    await read('estado')
    throw failure
  })
}

/** Asks for the JavaScript and downloads it: it starts at the next launch,
 * or when she taps Atualizar. */
export async function checkBundle() {
  if (!Updates.isEnabled) return
  const { isAvailable } = await Updates.checkForUpdateAsync()
  if (isAvailable) await Updates.fetchUpdateAsync()
}

export async function checkForUpdate() {
  await Promise.all([checkApk(), checkBundle()])
}

/** Takes the test versions too, or only the stable ones. */
export async function chooseTest(test: boolean) {
  await read('canal', { test }).catch(async (failure: unknown) => {
    await read('estado')
    throw failure
  })
}

const refusal = (failure: unknown) =>
  failure instanceof Object && 'code' in failure && failure.code === 'busy'
    ? UPDATE_BLOCKED
    : 'Não foi possível baixar a atualização. Tente de novo com conexão.'

/** Atualizar: opens the APK's installer, or starts the JavaScript that is
 * here. Answers why not, when it cannot. */
export async function applyUpdate(): Promise<string | undefined> {
  if (apk?.waiting) {
    toast('Baixando a atualização…')
    return network('atualizacao', { action: 'instalar' }).then(
      () => undefined,
      refusal,
    )
  }
  if (!(await read('estado')).safe) return UPDATE_BLOCKED
  await Updates.reloadAsync()
  return undefined
}

/** The running version, its build and whether an update waits. */
export function useAppUpdate() {
  const { isUpdatePending, currentlyRunning } = Updates.useUpdates()
  const native = useSyncExternalStore(listen, () => apk)
  return {
    version: native?.name,
    /** The APK's code and, once updated, the JavaScript's id. */
    build:
      native &&
      [
        native.code,
        currentlyRunning.isEmbeddedLaunch
          ? undefined
          : currentlyRunning.updateId?.slice(0, 8),
      ]
        .filter(Boolean)
        .join(' · '),
    test: native?.test,
    ready: isUpdatePending || !!native?.waiting,
  }
}
