import {toast} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {Copy, Fingerprint, Smartphone} from 'lucide-react'
import {useId, useState} from 'react'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {CodeCells} from '@/shared/ui/CodeCells'
import {FormError} from '@/shared/ui/FormError'
import {Qr} from '@/shared/ui/Qr'

import {addPasskey, beginTotp, confirmTotp} from './api'
import {notifyError, useStepUp} from './StepUp'
import {passkeysSupported} from './webauthn'

type Props = {onDone?: () => void}

/** A name, then the browser's own passkey prompt. */
export function PasskeyEnrol({onDone}: Props) {
    const id = useId()
    const [label, setLabel] = useState('')
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const add = useMutation({
        mutationFn: () => stepUp(() => addPasskey(label.trim() || en.passkeys.defaultLabel)),
        onSuccess: async () => {
            await queryClient.invalidateQueries({queryKey: ['auth']})
            toast({title: en.passkeys.added, tone: 'success'})
            setLabel('')
            onDone?.()
        },
    })
    if (!passkeysSupported()) return <p className='text-sm text-(--mz-text-dim)'>{en.passkeys.unsupported}</p>
    return (
        <form
            className='flex flex-col gap-3'
            onSubmit={(e) => {
                e.preventDefault()
                add.mutate()
            }}
        >
            <div className='flex flex-wrap items-end gap-3'>
                <div className='k-field min-w-48 flex-1'>
                    <label
                        className='k-label'
                        htmlFor={id}
                    >
                        {en.passkeys.label}
                    </label>
                    <input
                        id={id}
                        className='k-input'
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        placeholder={en.passkeys.labelPlaceholder}
                        maxLength={64}
                    />
                </div>
                <Button
                    type='submit'
                    loading={add.isPending}
                >
                    <Fingerprint className='k-icon' />
                    {en.passkeys.create}
                </Button>
            </div>
            <FormError error={add.error} />
        </form>
    )
}

/** The key as a QR code and as text, then a code from the app confirms it. */
export function TotpEnrol({onDone, start = en.totp.enrol}: Props & {start?: string}) {
    const id = useId()
    const [enrolment, setEnrolment] = useState<Schemas['TotpEnrolment'] | null>(null)
    const [code, setCode] = useState('')
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const begin = useMutation({mutationFn: () => stepUp(beginTotp), onSuccess: setEnrolment, onError: notifyError})
    const confirm = useMutation({
        mutationFn: () => stepUp(() => confirmTotp(enrolment?.enrolment ?? '', code)),
        onSuccess: async () => {
            await queryClient.invalidateQueries({queryKey: ['auth']})
            toast({title: en.totp.enrolled, tone: 'success'})
            setEnrolment(null)
            setCode('')
            onDone?.()
        },
    })

    if (!enrolment)
        return (
            <Button
                variant='secondary'
                loading={begin.isPending}
                onClick={() => begin.mutate()}
            >
                <Smartphone className='k-icon' />
                {start}
            </Button>
        )
    return (
        <form
            className='flex flex-col gap-4 sm:flex-row sm:items-start'
            onSubmit={(e) => {
                e.preventDefault()
                confirm.mutate()
            }}
        >
            <Qr
                text={enrolment.uri}
                label={en.totp.qr}
            />
            <div className='flex min-w-0 flex-1 flex-col gap-3'>
                <p className='text-sm text-(--mz-text-dim)'>{en.totp.scan}</p>
                <div className='flex items-center gap-2'>
                    <code className='min-w-0 flex-1 rounded-md bg-(--mz-well) px-2 py-1.5 font-mono text-xs break-all'>
                        {enrolment.secret.match(/.{1,4}/g)?.join(' ')}
                    </code>
                    <Button
                        variant='ghost'
                        size='sm'
                        icon
                        aria-label={en.recoveryCodes.copy}
                        onClick={() => void navigator.clipboard.writeText(enrolment.secret)}
                    >
                        <Copy className='k-icon k-icon--sm' />
                    </Button>
                </div>
                <div className='k-field'>
                    <label
                        className='k-label'
                        htmlFor={id}
                    >
                        {en.totp.confirmCode}
                    </label>
                    <CodeCells
                        id={id}
                        value={code}
                        onChange={setCode}
                        autoFocus
                    />
                </div>
                <FormError error={confirm.error} />
                <Button
                    type='submit'
                    loading={confirm.isPending}
                >
                    {en.totp.confirm}
                </Button>
            </div>
        </form>
    )
}
