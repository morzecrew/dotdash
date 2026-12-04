import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {Copy, Download, Fingerprint, KeyRound, Lock, Plus} from 'lucide-react'
import {useId, useState} from 'react'

import {SettingsSection} from '@/features/settings/Section'
import {errorText, type Schemas} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, RowList} from '@/shared/ui/Card'
import {CodeCells} from '@/shared/ui/CodeCells'
import {ConfirmDialog, DialogFrame} from '@/shared/ui/Dialog'
import {Quiet} from '@/shared/ui/EmptyState'
import {FormField} from '@/shared/ui/FormField'
import {Qr} from '@/shared/ui/Qr'
import {Tag} from '@/shared/ui/StatusText'
import {toast} from '@/shared/ui/Toast'

import {
    addPasskey,
    beginTotp,
    confirmTotp,
    factorsQuery,
    makeRecoveryCodes,
    removePasskey,
    removeTotp,
    type Passkey,
} from './api'
import {notifyError, useStepUp} from './StepUp'
import {passkeysSupported} from './webauthn'

const t = en.settings

/** Settings › Login: how the operator signs in. Everything takes effect at once; the passphrase is under Backups. */
export function LoginSettings() {
    return (
        <SettingsSection
            title={t.login}
            line={t.loginLine}
            applies={
                <>
                    {t.loginApplies[0]} <b>{t.atOnceWord}</b>
                    {t.loginApplies[1]}
                </>
            }
        >
            <Passkeys />
            <SecondFactors />
            <p className='st-pointer'>
                <Lock className='k-icon' />
                <span>
                    {t.passphraseAt}{' '}
                    <Link
                        to='/settings/backups'
                        className='k-link'
                    >
                        {t.backups}
                    </Link>
                    .
                </span>
            </p>
        </SettingsSection>
    )
}

/** Removing or turning off a factor: confirmed, then step-up if the service asks. */
function useRemoval(remove: () => Promise<unknown>, done: string) {
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    return useMutation({
        mutationFn: () => stepUp(remove),
        onSuccess: async () => {
            await queryClient.invalidateQueries({queryKey: ['auth']})
            toast({title: done, tone: 'success'})
        },
        onError: notifyError,
    })
}

const created = (iso: string) => new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})

function Passkeys() {
    const {passkeys} = useSuspenseQuery(factorsQuery).data
    const [adding, setAdding] = useState(false)
    return (
        <Card
            title={en.passkeys.title}
            meta={en.passkeys.main}
            actions={
                passkeysSupported() && (
                    <Button
                        size='sm'
                        onClick={() => setAdding(true)}
                    >
                        <Plus className='k-icon k-icon--sm' />
                        {en.passkeys.add}
                    </Button>
                )
            }
        >
            {passkeys.length === 0 ? (
                <Quiet className='border-t border-(--k-divider)'>{en.passkeys.none}</Quiet>
            ) : (
                <RowList>
                    {passkeys.map((p) => (
                        <PasskeyRow
                            key={p.id}
                            passkey={p}
                        />
                    ))}
                </RowList>
            )}
            {adding && <AddPasskey onClose={() => setAdding(false)} />}
        </Card>
    )
}

function PasskeyRow({passkey}: {passkey: Passkey}) {
    const remove = useRemoval(() => removePasskey(passkey.id), en.passkeys.removed)
    const used = passkey.last_used_at
        ? en.passkeys.used(ago(Date.parse(passkey.last_used_at) / 1000))
        : en.passkeys.neverUsed
    return (
        <div className='k-row'>
            <span className='k-row__lead'>
                <KeyRound className='k-icon' />
            </span>
            <span className='k-row__main'>
                <span className='k-row__title'>
                    {passkey.label}
                    {passkey.backed_up && <Tag>{en.passkeys.synced}</Tag>}
                </span>
                <span className='k-row__meta'>
                    {en.passkeys.created(created(passkey.created_at))} · {used}
                </span>
            </span>
            <ConfirmDialog
                title={en.passkeys.removeTitle(passkey.label)}
                description={en.passkeys.removeDescription}
                confirm={en.passkeys.remove}
                danger
                onConfirm={() => remove.mutate()}
                trigger={
                    <Button
                        variant='ghost'
                        size='sm'
                        aria-label={`${en.passkeys.remove} ${passkey.label}`}
                    >
                        {en.passkeys.remove}
                    </Button>
                }
            />
        </div>
    )
}

/** A name, then the browser's own passkey prompt. */
function AddPasskey({onClose}: {onClose: () => void}) {
    const id = useId()
    const [label, setLabel] = useState('')
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const add = useMutation({
        mutationFn: () => stepUp(() => addPasskey(label.trim() || en.passkeys.defaultLabel)),
        onSuccess: async () => {
            await queryClient.invalidateQueries({queryKey: ['auth']})
            toast({title: en.passkeys.added, tone: 'success'})
            onClose()
        },
    })
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            size='sm'
            title={en.passkeys.add}
            description={en.passkeys.description}
            onSubmit={(e) => {
                e.preventDefault()
                add.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={add.isPending}
                    >
                        <Fingerprint className='k-icon k-icon--sm' />
                        {en.passkeys.create}
                    </Button>
                </>
            }
        >
            <FormField
                label={en.passkeys.label}
                htmlFor={id}
                error={
                    add.error &&
                    !(add.error instanceof Error && add.error.name === 'StepUpCancelled') &&
                    errorText(add.error)
                }
            >
                <input
                    id={id}
                    className='k-input'
                    value={label}
                    placeholder={en.passkeys.labelPlaceholder}
                    maxLength={64}
                    autoFocus
                    onChange={(e) => setLabel(e.target.value)}
                />
            </FormField>
        </DialogFrame>
    )
}

function SecondFactors() {
    const {totp, recovery_codes} = useSuspenseQuery(factorsQuery).data
    const left = recovery_codes ?? 0
    const removeT = useRemoval(removeTotp, en.totp.removed)
    return (
        <Card
            title={t.secondFactors}
            meta={t.secondFactorsMeta}
        >
            <div className='k-card__body st-rows'>
                <FormField
                    row
                    label={en.totp.app}
                    info={en.totp.description}
                    line={totp ? en.totp.onLine : en.totp.off}
                >
                    <TotpSetup start={totp ? en.totp.replace : en.totp.setUp} />
                    {totp && (
                        <ConfirmDialog
                            title={en.totp.removeTitle}
                            description={en.totp.removeDescription}
                            confirm={en.totp.remove}
                            danger
                            onConfirm={() => removeT.mutate()}
                            trigger={
                                <Button
                                    variant='ghost'
                                    size='sm'
                                >
                                    {en.totp.remove}
                                </Button>
                            }
                        />
                    )}
                </FormField>
                <FormField
                    row
                    label={en.recoveryCodes.title}
                    info={en.recoveryCodes.description}
                    line={
                        left ? (
                            en.recoveryCodes.leftLine(left)
                        ) : (
                            <span className='k-status--warn'>{en.recoveryCodes.noneLeft}</span>
                        )
                    }
                >
                    <RecoveryCodes left={left} />
                </FormField>
            </div>
        </Card>
    )
}

/** The key as a QR code and as text, then a code from the app confirms it: in a dialog, from the row's button. */
function TotpSetup({start}: {start: string}) {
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
        },
    })
    const close = () => {
        setEnrolment(null)
        setCode('')
        confirm.reset()
    }
    return (
        <>
            <Button
                variant={start === en.totp.setUp ? 'secondary' : 'ghost'}
                size='sm'
                loading={begin.isPending}
                onClick={() => begin.mutate()}
            >
                {start}
            </Button>
            {enrolment && (
                <DialogFrame
                    open
                    onOpenChange={(open) => !open && close()}
                    title={en.totp.title}
                    description={en.totp.scan}
                    onSubmit={(e) => {
                        e.preventDefault()
                        confirm.mutate()
                    }}
                    footer={
                        <>
                            <Button
                                variant='ghost'
                                className='ml-auto'
                                onClick={close}
                            >
                                {en.common.cancel}
                            </Button>
                            <Button
                                type='submit'
                                variant='primary'
                                disabled={code.length < 6}
                                loading={confirm.isPending}
                            >
                                {en.totp.confirm}
                            </Button>
                        </>
                    }
                >
                    <div className='flex flex-wrap items-start gap-4'>
                        <Qr
                            text={enrolment.uri}
                            label={en.totp.qr}
                        />
                        <div className='k-fields min-w-0 flex-1'>
                            <FormField label={en.totp.secret}>
                                <span className='k-codeblock'>
                                    <span className='k-code__text'>{enrolment.secret.match(/.{1,4}/g)?.join(' ')}</span>
                                    <button
                                        type='button'
                                        className='k-code__copy'
                                        aria-label={en.recoveryCodes.copy}
                                        onClick={() => void navigator.clipboard.writeText(enrolment.secret)}
                                    >
                                        <Copy className='k-icon k-icon--sm' />
                                    </button>
                                </span>
                            </FormField>
                            <FormField
                                label={en.totp.confirmCode}
                                htmlFor={id}
                                error={confirm.error && errorText(confirm.error)}
                            >
                                <CodeCells
                                    id={id}
                                    value={code}
                                    onChange={setCode}
                                    autoFocus
                                />
                            </FormField>
                        </div>
                    </div>
                </DialogFrame>
            )}
        </>
    )
}

function RecoveryCodes({left}: {left: number}) {
    const [codes, setCodes] = useState<string[] | null>(null)
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const make = useMutation({
        mutationFn: () => stepUp(makeRecoveryCodes),
        onSuccess: async (made) => {
            setCodes(made.codes)
            await queryClient.invalidateQueries({queryKey: ['auth']})
        },
        onError: notifyError,
    })
    const text = codes?.join('\n') ?? ''

    function download() {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(new Blob([`${text}\n`], {type: 'text/plain'}))
        link.download = 'dotdash-manager-recovery-codes.txt'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }

    return (
        <>
            <Button
                variant={left ? 'ghost' : 'secondary'}
                size='sm'
                loading={make.isPending}
                onClick={() => make.mutate()}
            >
                {left ? en.recoveryCodes.regenerate : en.recoveryCodes.generate}
            </Button>
            {/* Shown once: closing it drops them from the page. */}
            <DialogFrame
                open={codes !== null}
                onOpenChange={(open) => !open && setCodes(null)}
                title={en.recoveryCodes.title}
                description={en.recoveryCodes.shownOnce}
                footer={
                    <>
                        <Button
                            variant='ghost'
                            className='ml-auto'
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText(text)
                                    .then(() => toast({title: en.recoveryCodes.copied}))
                            }
                        >
                            <Copy className='k-icon k-icon--sm' />
                            {en.recoveryCodes.copy}
                        </Button>
                        <Button onClick={download}>
                            <Download className='k-icon k-icon--sm' />
                            {en.recoveryCodes.download}
                        </Button>
                        <Button
                            variant='primary'
                            onClick={() => setCodes(null)}
                        >
                            {en.recoveryCodes.done}
                        </Button>
                    </>
                }
            >
                <ol className='grid grid-cols-2 gap-2 font-mono text-sm'>
                    {codes?.map((code) => (
                        <li
                            key={code}
                            className='k-codeblock justify-center'
                        >
                            {code}
                        </li>
                    ))}
                </ol>
            </DialogFrame>
        </>
    )
}
