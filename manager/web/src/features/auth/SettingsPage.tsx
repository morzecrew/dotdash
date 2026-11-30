import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
    Badge,
    Button,
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    PageHeader,
    SectionHeader,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Copy, Download, KeyRound, ListChecks, Trash2} from 'lucide-react'
import {useState} from 'react'

import {ago, dateTime} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {factorsQuery, makeRecoveryCodes, removePasskey, removeTotp, type Passkey} from './api'
import {PasskeyEnrol, TotpEnrol} from './Enrol'
import {notifyError, useStepUp} from './StepUp'

export function SettingsPage() {
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={en.settings.title}
            />
            <section className='flex flex-col gap-4'>
                <SectionHeader
                    title={en.settings.login}
                    description={en.settings.loginDescription}
                />
                <Passkeys />
                <div className='grid gap-4 lg:grid-cols-2'>
                    <Totp />
                    <RecoveryCodes />
                </div>
            </section>
        </div>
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

function Confirm({
    title,
    description,
    action,
    onConfirm,
}: {
    title: string
    description: string
    action: string
    onConfirm: () => void
}) {
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    tone='danger'
                >
                    <Trash2 />
                    {action}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{en.stepUp.cancel}</AlertDialogCancel>
                    <AlertDialogAction
                        tone='danger'
                        onClick={onConfirm}
                    >
                        {action}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}

function Passkeys() {
    const {passkeys} = useSuspenseQuery(factorsQuery).data
    return (
        <Card>
            <CardHeader>
                <CardTitle>{en.passkeys.title}</CardTitle>
                <CardDescription>{en.passkeys.description}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
                {passkeys.length === 0 ? (
                    <p className='text-sm text-(--mz-text-dim)'>{en.passkeys.none}</p>
                ) : (
                    <ul className='flex flex-col divide-y divide-(--mz-border)'>
                        {passkeys.map((p) => (
                            <PasskeyRow
                                key={p.id}
                                passkey={p}
                            />
                        ))}
                    </ul>
                )}
                <PasskeyEnrol />
            </CardContent>
        </Card>
    )
}

function PasskeyRow({passkey}: {passkey: Passkey}) {
    const remove = useRemoval(() => removePasskey(passkey.id), en.passkeys.removed)
    const used = passkey.last_used_at
        ? en.passkeys.used(ago(Date.parse(passkey.last_used_at) / 1000))
        : en.passkeys.neverUsed
    return (
        <li className='flex flex-wrap items-center gap-3 py-3 first:pt-0'>
            <span className='grid size-9 place-items-center rounded-lg bg-(--mz-well) text-(--mz-primary-text)'>
                <KeyRound className='size-4' />
            </span>
            <div className='flex min-w-0 flex-1 flex-col'>
                <span className='flex items-center gap-2 font-medium'>
                    {passkey.label}
                    {passkey.backed_up && (
                        <Badge
                            variant='soft'
                            tone='info'
                        >
                            {en.passkeys.synced}
                        </Badge>
                    )}
                </span>
                <span className='text-xs text-(--mz-text-dim)'>
                    {en.passkeys.created(dateTime(passkey.created_at))} · {used}
                    {passkey.transports?.length ? ` · ${passkey.transports.join(', ')}` : ''}
                </span>
            </div>
            <Confirm
                title={en.passkeys.removeTitle(passkey.label)}
                description={en.passkeys.removeDescription}
                action={en.passkeys.remove}
                onConfirm={() => remove.mutate()}
            />
        </li>
    )
}

function Totp() {
    const {totp} = useSuspenseQuery(factorsQuery).data
    const remove = useRemoval(removeTotp, en.totp.removed)
    return (
        <Card>
            <CardHeader>
                <CardTitle>{en.totp.title}</CardTitle>
                <CardDescription>{en.totp.description}</CardDescription>
                <CardAction>
                    <Badge
                        variant='soft'
                        tone={totp ? 'success' : undefined}
                    >
                        {totp ? en.totp.on : en.totp.off}
                    </Badge>
                </CardAction>
            </CardHeader>
            <CardContent className='flex flex-wrap items-start gap-3'>
                <TotpEnrol start={totp ? en.totp.replace : en.totp.enrol} />
                {totp && (
                    <Confirm
                        title={en.totp.removeTitle}
                        description={en.totp.removeDescription}
                        action={en.totp.remove}
                        onConfirm={() => remove.mutate()}
                    />
                )}
            </CardContent>
        </Card>
    )
}

function RecoveryCodes() {
    const left = useSuspenseQuery(factorsQuery).data.recovery_codes ?? 0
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
        <Card>
            <CardHeader>
                <CardTitle>{en.recoveryCodes.title}</CardTitle>
                <CardDescription>{en.recoveryCodes.description}</CardDescription>
                <CardAction>
                    <Badge
                        variant='soft'
                        tone={left ? 'success' : 'warning'}
                    >
                        {left ? en.recoveryCodes.left(left) : en.recoveryCodes.none}
                    </Badge>
                </CardAction>
            </CardHeader>
            <CardContent>
                <Button
                    variant='secondary'
                    loading={make.isPending}
                    onClick={() => make.mutate()}
                >
                    <ListChecks />
                    {left ? en.recoveryCodes.regenerate : en.recoveryCodes.generate}
                </Button>
            </CardContent>
            {/* Shown once: closing it drops them from the page. */}
            <Dialog
                open={codes !== null}
                onOpenChange={(open) => !open && setCodes(null)}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{en.recoveryCodes.title}</DialogTitle>
                        <DialogDescription>{en.recoveryCodes.shownOnce}</DialogDescription>
                    </DialogHeader>
                    <ol className='grid grid-cols-2 gap-2 font-mono text-sm'>
                        {codes?.map((code) => (
                            <li
                                key={code}
                                className='rounded-md bg-(--mz-well) px-3 py-2 text-center'
                            >
                                {code}
                            </li>
                        ))}
                    </ol>
                    <DialogFooter>
                        <Button
                            variant='ghost'
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText(text)
                                    .then(() => toast({title: en.recoveryCodes.copied}))
                            }
                        >
                            <Copy />
                            {en.recoveryCodes.copy}
                        </Button>
                        <Button
                            variant='secondary'
                            onClick={download}
                        >
                            <Download />
                            {en.recoveryCodes.download}
                        </Button>
                        <Button onClick={() => setCodes(null)}>{en.recoveryCodes.done}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    )
}
