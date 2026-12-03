import {en} from '@/shared/i18n/en'

/**
 * Passkeys through the browser's own JSON helpers (Chrome 129, Firefox 119, Safari 18.4): the service's options
 * are WebAuthn's JSON form, and `toJSON()` is the answer it reads.
 */
export const passkeysSupported = () =>
    typeof PublicKeyCredential !== 'undefined' && 'parseCreationOptionsFromJSON' in PublicKeyCredential

function unsupported(): never {
    throw new Error(en.passkeys.unsupported)
}

/** The browser refuses or the operator cancels alike, with a NotAllowedError: say so plainly. */
async function ask(run: () => Promise<Credential | null>): Promise<Record<string, unknown>> {
    let credential: Credential | null
    try {
        credential = await run()
    } catch (error) {
        if (error instanceof DOMException && error.name === 'NotAllowedError')
            throw new Error(en.passkeys.cancelled, {cause: error})
        throw error
    }
    if (!(credential instanceof PublicKeyCredential)) throw new Error(en.passkeys.cancelled)
    return credential.toJSON() as Record<string, unknown>
}

export function createPasskey(options: Record<string, unknown>) {
    if (!passkeysSupported()) unsupported()
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(
        options as unknown as PublicKeyCredentialCreationOptionsJSON,
    )
    return ask(() => navigator.credentials.create({publicKey}))
}

export function getPasskey(options: Record<string, unknown>) {
    if (!passkeysSupported()) unsupported()
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(
        options as unknown as PublicKeyCredentialRequestOptionsJSON,
    )
    return ask(() => navigator.credentials.get({publicKey}))
}
