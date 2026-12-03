import {queryOptions, type QueryClient} from '@tanstack/react-query'
import {redirect} from '@tanstack/react-router'

import {api, ApiError, unwrap, type Schemas} from '@/shared/api/client'

import {createPasskey, getPasskey} from './webauthn'

export type Factors = Schemas['Factors']
export type Passkey = Schemas['PasskeyInfo']

/** The operator's login factors; also the session probe: it answers 401 without one. */
export const factorsQuery = queryOptions({
    queryKey: ['auth', 'factors'],
    queryFn: () => unwrap(api.GET('/api/auth/factors')),
})

export const hasFactor = (f: Factors) => f.passkeys.length > 0 || f.totp

/** For a route's `beforeLoad`: the factors of the session, or a redirect to Sign in. */
export async function requireSession(queryClient: QueryClient): Promise<Factors> {
    try {
        return await queryClient.fetchQuery({...factorsQuery, staleTime: 10_000})
    } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw redirect({to: '/sign-in'})
        throw error
    }
}

export async function signInWithPasskey() {
    const {ceremony, options} = await unwrap(api.POST('/api/auth/passkey/options'))
    const credential = await getPasskey(options)
    return unwrap(api.POST('/api/auth/passkey', {body: {ceremony, credential}}))
}

export const signInWithTotp = (code: string, passphrase: string) =>
    unwrap(api.POST('/api/auth/totp', {body: {code, passphrase}}))

export const signInWithCode = (code: string, passphrase: string) =>
    unwrap(api.POST('/api/auth/recovery-code', {body: {code, passphrase}}))

export const startRecovery = () => unwrap(api.POST('/api/auth/recovery/start'))

export const finishRecovery = (code: string, passphrase: string) =>
    unwrap(api.POST('/api/auth/recovery/finish', {body: {code, passphrase}}))

export const signOut = () => unwrap(api.POST('/api/auth/logout'))

export async function addPasskey(label: string) {
    const {ceremony, options} = await unwrap(api.POST('/api/auth/factors/passkeys/options'))
    const credential = await createPasskey(options)
    return unwrap(api.POST('/api/auth/factors/passkeys', {body: {ceremony, credential, label}}))
}

export const removePasskey = (id: string) =>
    unwrap(api.DELETE('/api/auth/factors/passkeys/{id}', {params: {path: {id}}}))

export const beginTotp = () => unwrap(api.POST('/api/auth/factors/totp'))

export const confirmTotp = (enrolment: string, code: string) =>
    unwrap(api.POST('/api/auth/factors/totp/confirm', {body: {enrolment, code}}))

export const removeTotp = () => unwrap(api.DELETE('/api/auth/factors/totp'))

export const makeRecoveryCodes = () => unwrap(api.POST('/api/auth/factors/recovery-codes'))
