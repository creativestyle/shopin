import { serves } from './shop'

/** Injection token: whether the shop serves a sign-in (an auth integration); without one it serves guests only. */
export const SIGN_IN = 'SIGN_IN'

export const signInProvider = {
  provide: SIGN_IN,
  // Read when the module starts, not on import
  useFactory: (): boolean => serves('auth'),
}
