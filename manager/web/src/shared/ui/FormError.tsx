import {Alert, AlertDescription} from '@morze/ui'

import {errorText} from '@/shared/api/client'

/** Why the last submit failed, under the form; nothing while it hasn't, or when a step-up was cancelled. */
export function FormError({error}: {error: unknown}) {
    if (!error || (error instanceof Error && error.name === 'StepUpCancelled')) return null
    return (
        <Alert
            tone='danger'
            live
        >
            <AlertDescription>{errorText(error)}</AlertDescription>
        </Alert>
    )
}
