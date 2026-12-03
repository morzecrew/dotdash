import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Checkbox,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    FieldHint,
    InfoTip,
    Input,
    Label,
    Separator,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Archive, Copy, Download, KeyRound, PlugZap, ShieldCheck, Sparkles} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {Command} from '@/features/machines/Tickets'
import type {Schemas} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {backupsQuery, makeKit, setMirror, takeSnapshot, testMirror, verifySnapshots, type RecoveryKit} from './api'

const t = en.backups
const RECIPIENT = '^age1[02-9ac-hj-np-z]{58}$'

export function download(name: string, text: string) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], {type: 'text/plain'}))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

/** Settings → Backups and recovery kit. */
export function BackupsSettings() {
    return (
        <div className='flex flex-col gap-4'>
            <RecoveryKitCard />
            <SnapshotsCard />
            <MirrorCard />
        </div>
    )
}

/**
 * The mirror: a second target every machine's backups and the snapshots go to. Scripts add it and never remove one,
 * so clearing or replacing it shows the command that takes the old one off each joined machine.
 */
function MirrorCard() {
    const id = useId()
    const backups = useSuspenseQuery(backupsQuery).data
    const [target, setTarget] = useState(backups.mirror ?? '')
    const [credentials, setCredentials] = useState('')
    const [remove, setRemove] = useState<Record<string, string>>({})
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const test = useMutation({mutationFn: testMirror, onError: notifyError})
    const save = useMutation({
        mutationFn: (body: {target: string | null; credentials?: string}) => stepUp(() => setMirror(body)),
        onSuccess: ({remove: commands, ...view}) => {
            queryClient.setQueryData(backupsQuery.queryKey, view)
            setRemove(commands)
            setTarget(view.mirror ?? '')
            setCredentials('')
            test.reset()
            toast({title: view.mirror ? t.mirrorSaved : t.mirrorCleared, tone: 'success'})
        },
    })
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-center gap-1.5'>
                    {t.mirror}
                    <InfoTip about={t.mirror}>{t.mirrorDescription}</InfoTip>
                </CardTitle>
                <CardDescription>{t.mirrorLine}</CardDescription>
            </CardHeader>
            <CardContent>
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        save.mutate({target: target.trim(), credentials: credentials || undefined})
                    }}
                >
                    <Field>
                        <Label htmlFor={id}>{t.mirrorTarget}</Label>
                        <Input
                            id={id}
                            className='font-mono text-xs'
                            value={target}
                            placeholder={t.mirrorPlaceholder}
                            pattern='[a-z0-9]+://\S+'
                            required
                            onChange={(e) => setTarget(e.target.value)}
                        />
                    </Field>
                    <CredentialField
                        label={t.mirrorCredential}
                        hint={t.mirrorCredentialHint}
                        kept={backups.mirror_credentials}
                        keptHint={en.start.credentialKept}
                        value={credentials}
                        onChange={setCredentials}
                        onDrop={() => save.mutate({target: backups.mirror ?? null, credentials: ''})}
                        dropLabel={en.start.dropCredential}
                    />
                    <FormError error={save.error} />
                    <div className='flex flex-wrap gap-2'>
                        <Button
                            type='submit'
                            loading={save.isPending}
                        >
                            {en.start.save}
                        </Button>
                        <Button
                            type='button'
                            variant='secondary'
                            disabled={!backups.mirror}
                            loading={test.isPending}
                            onClick={() => test.mutate()}
                        >
                            <PlugZap />
                            {en.start.test}
                        </Button>
                        {backups.mirror && (
                            <Button
                                type='button'
                                variant='ghost'
                                onClick={() => save.mutate({target: null})}
                            >
                                {t.clearMirror}
                            </Button>
                        )}
                    </div>
                    {test.data && (
                        <Alert
                            tone={test.data.ok ? 'success' : 'warning'}
                            live
                        >
                            <AlertDescription>{test.data.said}</AlertDescription>
                        </Alert>
                    )}
                    {backups.mirror && <p className='text-xs text-(--mz-text-dim)'>{t.mirrorJoined}</p>}
                    {Object.keys(remove).length > 0 && (
                        <Alert tone='warning'>
                            <AlertDescription className='flex flex-col gap-2'>
                                {t.mirrorRemove}
                                {Object.entries(remove).map(([name, command]) => (
                                    <span
                                        key={name}
                                        className='flex flex-col gap-1'
                                    >
                                        <span className='text-xs'>{name}</span>
                                        <Command text={command} />
                                    </span>
                                ))}
                            </AlertDescription>
                        </Alert>
                    )}
                </form>
            </CardContent>
        </Card>
    )
}

export function OutcomeLine({label, outcome}: {label: string; outcome: Schemas['Outcome'] | null | undefined}) {
    return (
        <div className='flex flex-wrap items-baseline gap-2 text-sm'>
            <span className='w-16 text-(--mz-text-dim)'>{label}</span>
            {outcome ? (
                <>
                    <Badge
                        variant='soft'
                        tone={outcome.ok ? 'success' : 'warning'}
                    >
                        {ago(outcome.at)}
                    </Badge>
                    <span className={outcome.ok ? undefined : 'text-(--mz-warning-text)'}>{outcome.said}</span>
                </>
            ) : (
                <span className='text-(--mz-text-dim)'>{t.never}</span>
            )}
        </div>
    )
}

function SnapshotsCard() {
    const backups = useSuspenseQuery(backupsQuery).data
    const queryClient = useQueryClient()
    const take = useMutation({
        mutationFn: takeSnapshot,
        onSuccess: (view) => {
            queryClient.setQueryData(backupsQuery.queryKey, view)
            toast({title: t.taken, tone: 'success'})
        },
        onError: notifyError,
    })
    const verify = useMutation({
        mutationFn: verifySnapshots,
        onSuccess: (view) => queryClient.setQueryData(backupsQuery.queryKey, view),
        onError: notifyError,
    })
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-center gap-1.5'>
                    {t.snapshots}
                    <InfoTip about={t.snapshots}>{t.snapshotsDescription}</InfoTip>
                </CardTitle>
                <CardDescription>{t.snapshotsLine}</CardDescription>
                <CardAction className='flex flex-wrap gap-2'>
                    <Button
                        variant='secondary'
                        loading={take.isPending}
                        onClick={() => take.mutate()}
                    >
                        <Archive />
                        {t.take}
                    </Button>
                    <Button
                        variant='secondary'
                        loading={verify.isPending}
                        onClick={() => verify.mutate()}
                    >
                        <ShieldCheck />
                        {t.verify}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
                <OutcomeLine
                    label={t.here}
                    outcome={backups.last_local}
                />
                <OutcomeLine
                    label={t.bucket}
                    outcome={backups.last_bucket}
                />
                {backups.mirror && (
                    <OutcomeLine
                        label={t.mirror}
                        outcome={backups.last_mirror}
                    />
                )}
                <Separator />
                <span className='flex items-center gap-1.5 text-sm font-medium'>
                    {t.verified}
                    <InfoTip about={t.verified}>{t.verifyDescription}</InfoTip>
                </span>
                <OutcomeLine
                    label={t.bucket}
                    outcome={backups.verified?.bucket}
                />
                {backups.mirror && (
                    <OutcomeLine
                        label={t.mirror}
                        outcome={backups.verified?.mirror}
                    />
                )}
                <Separator />
                {backups.local.length === 0 ? (
                    <p className='text-sm text-(--mz-text-dim)'>{t.none}</p>
                ) : (
                    <ul className='flex flex-col gap-1 font-mono text-xs'>
                        {backups.local.map((f) => (
                            <li
                                key={f.name}
                                className='flex justify-between gap-4'
                            >
                                <span>{f.name}</span>
                                <span className='text-(--mz-text-dim)'>{t.size(f.size)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    )
}

export function RecoveryKitCard() {
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-center gap-1.5'>
                    {t.kit}
                    <InfoTip about={t.kit}>{t.kitDescription}</InfoTip>
                </CardTitle>
                <CardDescription>{t.kitLine}</CardDescription>
            </CardHeader>
            <CardContent>
                <KitMaker />
            </CardContent>
        </Card>
    )
}

/**
 * The recovery kit's recipient and the ways to make one. Keep it mounted while a kit may be in the making: a new
 * identity shows in its dialog, once.
 */
export function KitMaker() {
    const id = useId()
    const recipient = useSuspenseQuery(backupsQuery).data.recovery
    const [own, setOwn] = useState('')
    const [generated, setGenerated] = useState<RecoveryKit | null>(null)
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const kit = useMutation({
        mutationFn: (body: {recipient?: string; generate?: boolean}) => stepUp(() => makeKit(body)),
        onSuccess: async (made) => {
            await Promise.all([
                queryClient.invalidateQueries({queryKey: ['backups']}),
                queryClient.invalidateQueries({queryKey: ['draft']}),
            ])
            // A new identity is shown once, in its own dialog; a kit to a known recipient just downloads.
            if (made.identity) setGenerated(made)
            else {
                download(made.name, made.kit)
                toast({title: t.made, tone: 'success'})
                setOwn('')
            }
        },
        onError: notifyError,
    })

    return (
        <div className='flex flex-col gap-5'>
            <div className='flex flex-col gap-1'>
                <span className='text-sm text-(--mz-text-dim)'>{t.recipient}</span>
                {recipient ? (
                    <code className='font-mono text-xs break-all'>{recipient}</code>
                ) : (
                    <Alert tone='warning'>
                        <AlertDescription>{t.noRecipient}</AlertDescription>
                    </Alert>
                )}
            </div>
            <div className='grid gap-5 lg:grid-cols-2'>
                <div className='flex flex-col items-start gap-2'>
                    <Button
                        variant={recipient ? 'secondary' : 'primary'}
                        loading={kit.isPending && kit.variables?.generate}
                        onClick={() => kit.mutate({generate: true})}
                    >
                        <Sparkles />
                        {t.generate}
                    </Button>
                    <span className='text-xs text-(--mz-text-dim)'>{t.generateHint}</span>
                    {recipient && (
                        <>
                            <Button
                                variant='ghost'
                                loading={kit.isPending && !kit.variables?.generate && !kit.variables?.recipient}
                                onClick={() => kit.mutate({})}
                            >
                                <Download />
                                {t.again}
                            </Button>
                            <span className='text-xs text-(--mz-text-dim)'>{t.againHint}</span>
                        </>
                    )}
                </div>
                <form
                    className='flex flex-col gap-2'
                    onSubmit={(e) => {
                        e.preventDefault()
                        kit.mutate({recipient: own.trim()})
                    }}
                >
                    <Field>
                        <Label htmlFor={id}>{t.own}</Label>
                        <div className='flex gap-2'>
                            <Input
                                id={id}
                                className='flex-1 font-mono text-xs'
                                value={own}
                                placeholder={t.ownPlaceholder}
                                pattern={RECIPIENT}
                                required
                                onChange={(e) => setOwn(e.target.value)}
                            />
                            <Button
                                type='submit'
                                variant='secondary'
                                loading={kit.isPending && !!kit.variables?.recipient}
                            >
                                <KeyRound />
                                {t.makeOwn}
                            </Button>
                        </div>
                        <FieldHint>{t.ownHint}</FieldHint>
                    </Field>
                </form>
            </div>
            <SaveIdentity
                kit={generated}
                onDone={() => setGenerated(null)}
            />
        </div>
    )
}

/**
 * The identity a new kit was made to, shown this once: the dialog stays until the operator says it is saved, and
 * nothing of it outlives the dialog.
 */
function SaveIdentity({kit, onDone}: {kit: RecoveryKit | null; onDone: () => void}) {
    const id = useId()
    const [saved, setSaved] = useState(false)
    const identity = kit?.identity ?? ''
    const hold = (e: Event) => e.preventDefault()
    return (
        <Dialog
            open={kit !== null}
            onOpenChange={(open) => {
                if (!open && saved) {
                    setSaved(false)
                    onDone()
                }
            }}
        >
            <DialogContent
                showCloseButton={false}
                onEscapeKeyDown={hold}
                onInteractOutside={hold}
            >
                <DialogHeader>
                    <DialogTitle>{t.saveTitle}</DialogTitle>
                    <DialogDescription>{t.saveDescription}</DialogDescription>
                </DialogHeader>
                <div className='flex flex-col gap-2'>
                    <span className='text-sm text-(--mz-text-dim)'>{t.identity}</span>
                    <code
                        data-testid='identity'
                        className='rounded-md bg-(--mz-well) px-3 py-2 font-mono text-xs break-all'
                    >
                        {identity}
                    </code>
                    <div className='flex flex-wrap gap-2'>
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText(identity)
                                    .then(() => toast({title: en.common.copied}))
                            }
                        >
                            <Copy />
                            {en.common.copy}
                        </Button>
                        <Button
                            variant='secondary'
                            size='sm'
                            onClick={() =>
                                download('dotdash-manager-recovery-identity.txt', `# ${kit?.recipient}\n${identity}\n`)
                            }
                        >
                            <Download />
                            {t.saveIdentity}
                        </Button>
                        <Button
                            variant='secondary'
                            size='sm'
                            onClick={() => kit && download(kit.name, kit.kit)}
                        >
                            <Download />
                            {t.saveKit}
                        </Button>
                    </div>
                    <p className='text-xs text-(--mz-text-dim)'>{t.restoreHint}</p>
                </div>
                <div className='flex items-center gap-2'>
                    <Checkbox
                        id={id}
                        checked={saved}
                        onCheckedChange={(on) => setSaved(on === true)}
                    />
                    <Label htmlFor={id}>{t.saved}</Label>
                </div>
                <DialogFooter>
                    <Button
                        disabled={!saved}
                        onClick={() => {
                            setSaved(false)
                            onDone()
                        }}
                    >
                        {t.done}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
