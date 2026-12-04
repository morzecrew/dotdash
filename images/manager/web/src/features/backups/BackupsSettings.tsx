import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {
    Archive,
    CircleHelp,
    Cloud,
    Copy,
    Download,
    Ellipsis,
    Info,
    KeyRound,
    Lock,
    PlugZap,
    ShieldCheck,
    Sparkles,
    TriangleAlert,
} from 'lucide-react'
import {useContext, useId, useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {SettingsSection} from '@/features/settings/Section'
import {changePassphrase, Locking} from '@/features/vault/api'
import {errorText, type Schemas} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {Card, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {DialogFrame} from '@/shared/ui/Dialog'
import {FormField} from '@/shared/ui/FormField'
import {MenuContent, MenuItem} from '@/shared/ui/Menu'
import {Hint} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {
    backupsQuery,
    makeKit,
    setMirror,
    takeSnapshot,
    testMirror,
    verifySnapshots,
    type Backups,
    type RecoveryKit,
} from './api'

const t = en.backups
const RECIPIENT = '^age1[02-9ac-hj-np-z]{58}$'

type Outcome = Schemas['Outcome']

export function download(name: string, text: string) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], {type: 'text/plain'}))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

/** "3 h" and "ago": a snapshot's age as a figure and its unit. */
export function age(at: number, now = Date.now() / 1000): [string, string] {
    const minutes = Math.floor((now - at) / 60)
    if (minutes < 1) return [t.justNow, '']
    if (minutes < 60) return [`${minutes} min`, t.ago]
    const hours = Math.floor(minutes / 60)
    if (hours < 48) return [`${hours} h`, t.ago]
    return [`${Math.floor(hours / 24)} d`, t.ago]
}

/** "4 Dec, 10:05 UTC". */
const stamp = (at: number) =>
    `${new Date(at * 1000).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC'})} UTC`

/** 2.2 MB, or 163 KB under a megabyte. */
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : t.size(bytes))

/** Settings › Backups and recovery: the snapshots as status, and the ways back: the kit, the mirror, the passphrase. */
export function BackupsSettings() {
    const backups = useSuspenseQuery(backupsQuery).data
    const [mirroring, setMirroring] = useState(false)
    return (
        <SettingsSection
            title={t.title}
            line={t.line}
            applies={
                <>
                    {t.applies[0]} <b>{t.atOnceWord}</b>
                    {t.applies[1]}
                </>
            }
        >
            <Snapshots
                backups={backups}
                onMirror={() => setMirroring(true)}
            />
            <Card
                title={t.recovery}
                meta={t.recoveryMeta}
            >
                <RowList>
                    <KitRow recipient={backups.recovery} />
                    <MirrorRow
                        backups={backups}
                        onChange={() => setMirroring(true)}
                    />
                    <PassphraseRow />
                </RowList>
            </Card>
            {mirroring && (
                <MirrorDialog
                    backups={backups}
                    onClose={() => setMirroring(false)}
                />
            )}
        </SettingsSection>
    )
}

function WhereCell({label, outcome}: {label: string; outcome: Outcome | null | undefined}) {
    if (!outcome)
        return (
            <div
                className='bk-where__cell'
                role='listitem'
                aria-label={label}
            >
                <span className='bk-where__label'>{label}</span>
                <span className='bk-where__value bk-where__value--none'>{t.never}</span>
            </div>
        )
    const [value, unit] = age(outcome.at)
    return (
        <div
            className={outcome.ok ? 'bk-where__cell' : 'bk-where__cell bk-where__cell--warn'}
            role='listitem'
            aria-label={label}
        >
            <span className='bk-where__label'>{label}</span>
            <span className='bk-where__value'>
                {value}
                {unit && <span className='k-unit'>{unit}</span>}
            </span>
            <span
                className='bk-where__meta'
                title={outcome.ok ? outcome.said : undefined}
            >
                {outcome.ok ? stamp(outcome.at) : outcome.said}
            </span>
        </div>
    )
}

function Snapshots({backups, onMirror}: {backups: Backups; onMirror: () => void}) {
    const queryClient = useQueryClient()
    const [listing, setListing] = useState(false)
    const take = useMutation({
        mutationFn: takeSnapshot,
        onSuccess: (view) => {
            queryClient.setQueryData(backupsQuery.queryKey, view)
            toast({title: t.taken, description: view.mirror ? t.takenMirror : t.takenBucket, icon: Archive})
        },
        onError: notifyError,
    })
    const verify = useMutation({
        mutationFn: verifySnapshots,
        onSuccess: (view) => {
            queryClient.setQueryData(backupsQuery.queryKey, view)
            toast({title: t.verified, description: t.verifiedLine, icon: ShieldCheck})
        },
        onError: notifyError,
    })
    const {bucket, mirror} = backups.verified ?? {}
    const checked = [bucket, mirror].filter((o): o is Outcome => !!o)
    const failed = mirror && !mirror.ok ? 'mirror' : bucket && !bucket.ok ? 'bucket' : null
    const newest = Math.max(...checked.map((o) => o.at))
    const total = backups.local.reduce((n, f) => n + f.size, 0)
    return (
        <Card
            title={
                <span className='inline-flex items-center gap-2'>
                    {t.snapshots}
                    <Hint content={t.snapshotsDescription}>
                        <button
                            type='button'
                            className='k-info'
                            aria-label={en.kit.about(t.snapshots)}
                        >
                            <CircleHelp className='k-icon' />
                        </button>
                    </Hint>
                </span>
            }
            actions={
                <>
                    <Button
                        variant='ghost'
                        size='sm'
                        loading={verify.isPending}
                        onClick={() => verify.mutate()}
                    >
                        <ShieldCheck className='k-icon k-icon--sm' />
                        {t.verify}
                    </Button>
                    <Button
                        size='sm'
                        loading={take.isPending}
                        onClick={() => take.mutate()}
                    >
                        <Archive className='k-icon k-icon--sm' />
                        {t.take}
                    </Button>
                </>
            }
        >
            <div
                className='bk-where'
                role='list'
                aria-label={t.where}
            >
                <WhereCell
                    label={t.here}
                    outcome={backups.last_local}
                />
                <WhereCell
                    label={t.bucket}
                    outcome={backups.last_bucket}
                />
                {backups.mirror ? (
                    <WhereCell
                        label={t.mirror}
                        outcome={backups.last_mirror}
                    />
                ) : (
                    <div
                        className='bk-where__cell'
                        role='listitem'
                        aria-label={t.mirror}
                    >
                        <span className='bk-where__label'>{t.mirror}</span>
                        <span className='bk-where__value bk-where__value--none'>{t.noMirror}</span>
                        <Button
                            variant='link'
                            className='text-xs'
                            onClick={onMirror}
                        >
                            {t.setUpMirror}
                        </Button>
                    </div>
                )}
            </div>
            <RowList>
                <div className='k-row'>
                    <span className={failed ? 'k-row__lead text-(--mz-warning)' : 'k-row__lead'}>
                        {failed ? <TriangleAlert className='k-icon' /> : <ShieldCheck className='k-icon' />}
                    </span>
                    <span className='k-row__main'>
                        <span className={failed ? 'k-row__title k-status--warn' : 'k-row__title'}>
                            {!checked.length
                                ? t.notVerified
                                : failed
                                  ? t.verifyFailed(failed === 'mirror' ? t.mirrorWord : t.bucketWord)
                                  : mirror
                                    ? t.verifyBoth
                                    : t.verifyBucket}
                        </span>
                        <span className='k-row__meta'>
                            {checked.length
                                ? [
                                      failed === 'mirror' && bucket?.ok
                                          ? t.bucketOpened
                                          : mirror && !failed && t.verifyWhat,
                                      ago(newest),
                                      !failed && t.daily,
                                  ]
                                      .filter(Boolean)
                                      .join(' · ')
                                : t.verifyDescription}
                        </span>
                    </span>
                    {failed === 'mirror' && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={onMirror}
                        >
                            {t.checkMirror}
                        </Button>
                    )}
                </div>
                <div className='k-row'>
                    <span className='k-row__lead'>
                        <Archive className='k-icon' />
                    </span>
                    <span className='k-row__main'>
                        <span className='k-row__title'>
                            {backups.local.length ? t.count(backups.local.length, size(total)) : t.none}
                        </span>
                        <span className='k-row__meta'>{t.kept}</span>
                    </span>
                    {backups.local.length > 0 && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setListing(true)}
                        >
                            {t.showAll(backups.local.length)}
                        </Button>
                    )}
                </div>
            </RowList>
            {listing && (
                <SnapshotsDialog
                    backups={backups}
                    total={size(total)}
                    onClose={() => setListing(false)}
                />
            )}
        </Card>
    )
}

const now = () => Date.now() / 1000
const utcDay = (at: number) => new Date(at * 1000).toISOString().slice(0, 10)

/** The snapshots here by day and time, newest first, with why each was taken: never by file name. */
function SnapshotsDialog({backups, total, onClose}: {backups: Backups; total: string; onClose: () => void}) {
    const files = backups.local.filter((f): f is typeof f & {at: number} => f.at != null).sort((a, b) => b.at - a.at)
    const today = utcDay(now())
    const yesterday = utcDay(now() - 86_400)
    const days = new Map<string, typeof files>()
    for (const f of files) days.set(utcDay(f.at), [...(days.get(utcDay(f.at)) ?? []), f])
    const label = (d: string) => {
        const name = new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
        })
        return d === today ? t.today(name) : d === yesterday ? t.yesterday(name) : name
    }
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            title={t.listTitle}
            description={t.listLine(backups.local.length, total)}
            note={t.kept30}
            footer={
                <Button
                    variant='ghost'
                    onClick={onClose}
                >
                    {en.kit.close}
                </Button>
            }
        >
            {[...days].map(([d, list]) => (
                <div key={d}>
                    <p className='bk-day'>{label(d)}</p>
                    {list.map((f) => (
                        <div
                            key={f.name}
                            className='bk-file'
                        >
                            <span>
                                {new Date(f.at * 1000).toLocaleTimeString('en-GB', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    hourCycle: 'h23',
                                    timeZone: 'UTC',
                                })}
                            </span>
                            <span className='k-dim'>{t.reasons[f.reason as keyof typeof t.reasons] ?? f.reason}</span>
                            <span className='bk-file__size'>{t.size(f.size)}</span>
                        </div>
                    ))}
                </div>
            ))}
        </DialogFrame>
    )
}

/** The recipient's ends, as wide as a row allows: "age1qz8n…v7k3f". */
const short = (recipient: string) => `${recipient.slice(0, 8)}…${recipient.slice(-5)}`

function KitRow({recipient}: {recipient: string | null}) {
    return (
        <div className='k-row'>
            <span className='k-row__lead'>
                <KeyRound className='k-icon' />
            </span>
            <span className='k-row__main'>
                <span className='k-row__title'>
                    {t.kit}
                    <Hint content={t.kitDescription}>
                        <button
                            type='button'
                            className='k-info'
                            aria-label={en.kit.about(t.kit)}
                        >
                            <CircleHelp className='k-icon' />
                        </button>
                    </Hint>
                </span>
                {recipient ? (
                    <span className='k-row__meta flex items-center gap-1.5'>
                        {t.to}
                        <Code value={recipient}>{short(recipient)}</Code>· {t.everySnapshot}
                    </span>
                ) : (
                    <span className='k-row__meta k-status--warn'>{t.noRecipient}</span>
                )}
            </span>
            <span className='k-row__end gap-1'>
                <KitMaker />
            </span>
        </div>
    )
}

/**
 * The ways to make a recovery kit: again to the recipient set up, to a new identity shown once, or to your own
 * recipient. Keep it mounted while a kit may be in the making: a new identity shows in its dialog, once.
 */
export function KitMaker() {
    const recipient = useSuspenseQuery(backupsQuery).data.recovery
    const [generated, setGenerated] = useState<RecoveryKit | null>(null)
    const [owning, setOwning] = useState(false)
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
                setOwning(false)
            }
        },
        onError: notifyError,
    })
    const generating = kit.isPending && !!kit.variables?.generate
    return (
        <>
            {recipient ? (
                <>
                    <Button
                        size='sm'
                        loading={kit.isPending && !kit.variables?.generate && !kit.variables?.recipient}
                        onClick={() => kit.mutate({})}
                    >
                        <Download className='k-icon k-icon--sm' />
                        {t.again}
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant='ghost'
                                size='sm'
                                icon
                                aria-label={t.otherWays}
                            >
                                <Ellipsis className='k-icon k-icon--sm' />
                            </Button>
                        </DropdownMenuTrigger>
                        <MenuContent className='w-70'>
                            <MenuItem
                                icon={Sparkles}
                                desc={t.generateHint}
                                onSelect={() => kit.mutate({generate: true})}
                            >
                                {t.generateNew}
                            </MenuItem>
                            <MenuItem
                                icon={KeyRound}
                                desc={t.ownHint}
                                onSelect={() => setOwning(true)}
                            >
                                {t.own}…
                            </MenuItem>
                        </MenuContent>
                    </DropdownMenu>
                </>
            ) : (
                <>
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => setOwning(true)}
                    >
                        {t.own}…
                    </Button>
                    <Button
                        variant='primary'
                        size='sm'
                        loading={generating}
                        onClick={() => kit.mutate({generate: true})}
                    >
                        <Sparkles className='k-icon k-icon--sm' />
                        {t.generate}
                    </Button>
                </>
            )}
            {owning && (
                <OwnRecipient
                    pending={kit.isPending}
                    error={kit.error}
                    onMake={(r) => kit.mutate({recipient: r})}
                    onClose={() => setOwning(false)}
                />
            )}
            <SaveIdentity
                kit={generated}
                onDone={() => setGenerated(null)}
            />
        </>
    )
}

function OwnRecipient({
    pending,
    error,
    onMake,
    onClose,
}: {
    pending: boolean
    error: unknown
    onMake: (recipient: string) => void
    onClose: () => void
}) {
    const id = useId()
    const [own, setOwn] = useState('')
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            title={t.own}
            description={t.ownHint}
            onSubmit={(e) => {
                e.preventDefault()
                onMake(own.trim())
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
                        loading={pending}
                    >
                        <KeyRound className='k-icon k-icon--sm' />
                        {t.makeOwn}
                    </Button>
                </>
            }
        >
            <FormField
                label={t.recipient}
                htmlFor={id}
                error={error ? errorText(error) : undefined}
            >
                <input
                    id={id}
                    className='k-input font-mono text-[13px]'
                    value={own}
                    placeholder={t.ownPlaceholder}
                    pattern={RECIPIENT}
                    required
                    autoFocus
                    onChange={(e) => setOwn(e.target.value)}
                />
            </FormField>
        </DialogFrame>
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
    const done = () => {
        setSaved(false)
        onDone()
    }
    return (
        <DialogFrame
            open={kit !== null}
            onOpenChange={(open) => !open && saved && done()}
            title={t.saveTitle}
            description={t.saveDescription}
            footer={
                <Button
                    variant='primary'
                    className='ml-auto'
                    disabled={!saved}
                    onClick={done}
                >
                    {t.done}
                </Button>
            }
        >
            <div className='k-fields'>
                <FormField
                    label={t.identity}
                    line={t.restoreHint}
                >
                    <span
                        data-testid='identity'
                        className='k-codeblock font-mono text-xs break-all'
                    >
                        {identity}
                    </span>
                    <span className='flex flex-wrap gap-2'>
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText(identity)
                                    .then(() => toast({title: en.common.copied}))
                            }
                        >
                            <Copy className='k-icon k-icon--sm' />
                            {en.common.copy}
                        </Button>
                        <Button
                            size='sm'
                            onClick={() =>
                                download('dotdash-manager-recovery-identity.txt', `# ${kit?.recipient}\n${identity}\n`)
                            }
                        >
                            <Download className='k-icon k-icon--sm' />
                            {t.saveIdentity}
                        </Button>
                        <Button
                            size='sm'
                            onClick={() => kit && download(kit.name, kit.kit)}
                        >
                            <Download className='k-icon k-icon--sm' />
                            {t.saveKit}
                        </Button>
                    </span>
                </FormField>
                <label className='k-checkline'>
                    <input
                        id={id}
                        type='checkbox'
                        className='k-check'
                        checked={saved}
                        onChange={(e) => setSaved(e.target.checked)}
                    />
                    {t.saved}
                </label>
            </div>
        </DialogFrame>
    )
}

function MirrorRow({backups, onChange}: {backups: Backups; onChange: () => void}) {
    const test = useMutation({mutationFn: testMirror, onError: notifyError})
    return (
        <div className='k-row'>
            <span className='k-row__lead'>
                <Cloud className='k-icon' />
            </span>
            <span className='k-row__main'>
                <span className='k-row__title'>
                    {t.mirror}
                    <Hint content={t.mirrorDescription}>
                        <button
                            type='button'
                            className='k-info'
                            aria-label={en.kit.about(t.mirror)}
                        >
                            <CircleHelp className='k-icon' />
                        </button>
                    </Hint>
                </span>
                {backups.mirror ? (
                    <span className='k-row__meta flex items-center gap-1.5'>
                        <Code value={backups.mirror} />
                        {backups.mirror_credentials && <>· {t.credentialKept}</>}
                        {test.data && (
                            <>
                                {' · '}
                                <span className={test.data.ok ? undefined : 'k-status--warn'}>{test.data.said}</span>
                            </>
                        )}
                    </span>
                ) : (
                    <span className='k-row__meta'>{t.mirrorNone}</span>
                )}
            </span>
            <span className='k-row__end gap-1'>
                {backups.mirror && (
                    <Button
                        variant='ghost'
                        size='sm'
                        loading={test.isPending}
                        onClick={() => test.mutate()}
                    >
                        <PlugZap className='k-icon k-icon--sm' />
                        {en.start.test}
                    </Button>
                )}
                <Button
                    variant='ghost'
                    size='sm'
                    onClick={onChange}
                >
                    {backups.mirror ? t.change : t.setUp}
                </Button>
            </span>
        </div>
    )
}

/**
 * The mirror: a second target every machine's backups and the snapshots go to. Scripts add it and never remove one,
 * so clearing or replacing it shows the command that takes the old one off each joined machine.
 */
function MirrorDialog({backups, onClose}: {backups: Backups; onClose: () => void}) {
    const id = useId()
    const [target, setTarget] = useState(backups.mirror ?? '')
    const [credentials, setCredentials] = useState('')
    const [replacing, setReplacing] = useState(!backups.mirror_credentials)
    const [remove, setRemove] = useState<Record<string, string> | null>(null)
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const test = useMutation({mutationFn: testMirror, onError: notifyError})
    const save = useMutation({
        mutationFn: (body: {target: string | null; credentials?: string}) => stepUp(() => setMirror(body)),
        onSuccess: ({remove: commands, ...view}) => {
            queryClient.setQueryData(backupsQuery.queryKey, view)
            toast({title: view.mirror ? t.mirrorSaved : t.mirrorCleared, tone: 'success'})
            if (Object.keys(commands).length) setRemove(commands)
            else onClose()
        },
    })
    const close = (open: boolean) => !open && onClose()
    if (remove)
        return (
            <DialogFrame
                open
                onOpenChange={close}
                title={t.mirrorSaved}
                description={t.mirrorRemove}
                footer={
                    <Button
                        variant='primary'
                        className='ml-auto'
                        onClick={onClose}
                    >
                        {t.done}
                    </Button>
                }
            >
                <div className='k-fields gap-3'>
                    {Object.entries(remove).map(([name, command]) => (
                        <FormField
                            key={name}
                            label={name}
                        >
                            <Code
                                value={command}
                                block
                            />
                        </FormField>
                    ))}
                    <p className='k-t-meta'>{t.mirrorJoined}</p>
                </div>
            </DialogFrame>
        )
    return (
        <DialogFrame
            open
            onOpenChange={close}
            title={t.mirror}
            description={t.mirrorDescription}
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate({target: target.trim(), credentials: credentials || undefined})
            }}
            footer={
                <>
                    {backups.mirror && (
                        <Button
                            variant='ghost'
                            className='mr-auto text-(--mz-danger-text)'
                            onClick={() => save.mutate({target: null})}
                        >
                            {t.clearMirror}
                        </Button>
                    )}
                    <Button
                        variant='ghost'
                        className={backups.mirror ? undefined : 'ml-auto'}
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <FormField
                    label={t.target}
                    htmlFor={`${id}-target`}
                    error={
                        save.error && !(save.error instanceof Error && save.error.name === 'StepUpCancelled')
                            ? errorText(save.error)
                            : undefined
                    }
                >
                    <input
                        id={`${id}-target`}
                        className='k-input font-mono text-[13px]'
                        value={target}
                        placeholder={t.mirrorPlaceholder}
                        pattern='[a-z0-9]+://\S+'
                        required
                        onChange={(e) => setTarget(e.target.value)}
                    />
                </FormField>
                <FormField
                    label={t.credential}
                    info={t.credentialInfo}
                    htmlFor={replacing ? `${id}-cred` : undefined}
                    line={t.mirrorCredentialHint}
                >
                    {replacing ? (
                        <textarea
                            id={`${id}-cred`}
                            className='st-textarea'
                            rows={3}
                            value={credentials}
                            autoComplete='off'
                            spellCheck={false}
                            onChange={(e) => setCredentials(e.target.value)}
                        />
                    ) : (
                        <span className='flex items-center gap-1'>
                            <span className='st-kept'>
                                <Lock className='k-icon' />
                                {t.keptWord}
                            </span>
                            <Button
                                variant='ghost'
                                size='sm'
                                onClick={() => setReplacing(true)}
                            >
                                {t.replace}
                            </Button>
                            <Button
                                variant='ghost'
                                size='sm'
                                onClick={() => save.mutate({target: backups.mirror ?? null, credentials: ''})}
                            >
                                {t.drop}
                            </Button>
                        </span>
                    )}
                </FormField>
                {backups.mirror && (
                    <p className='k-t-meta flex items-center gap-2'>
                        <PlugZap className='k-icon k-icon--sm' />
                        {test.data ? test.data.said : t.notTested}
                        <Button
                            variant='link'
                            className='text-xs'
                            loading={test.isPending}
                            onClick={() => test.mutate()}
                        >
                            {test.data ? t.testAgain : en.start.test}
                        </Button>
                    </p>
                )}
            </div>
        </DialogFrame>
    )
}

function PassphraseRow() {
    const [open, setOpen] = useState(false)
    return (
        <div className='k-row'>
            <span className='k-row__lead'>
                <Lock className='k-icon' />
            </span>
            <span className='k-row__main'>
                <span className='k-row__title'>{en.newPassphrase.title}</span>
                <span className='k-row__meta'>{en.newPassphrase.description}</span>
            </span>
            <Button
                variant='ghost'
                size='sm'
                onClick={() => setOpen(true)}
            >
                {t.change}
            </Button>
            {/* Mounted only while open, so closing it drops what was typed. */}
            {open && <PassphraseDialog onClose={() => setOpen(false)} />}
        </div>
    )
}

function PassphraseDialog({onClose}: {onClose: () => void}) {
    const id = useId()
    const [current, setCurrent] = useState('')
    const [passphrase, setPassphrase] = useState('')
    const [again, setAgain] = useState('')
    const stepUp = useStepUp()
    const locking = useContext(Locking)
    const change = useMutation({
        mutationFn: () => stepUp(() => changePassphrase(current, passphrase)),
        onSuccess: locking,
    })
    const mismatch = again.length > 0 && again !== passphrase
    const short = passphrase.length > 0 && passphrase.length < 12
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            title={en.newPassphrase.change}
            description={en.newPassphrase.dialogLine}
            onSubmit={(e) => {
                e.preventDefault()
                if (!mismatch) change.mutate()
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
                        loading={change.isPending}
                        disabled={!current || mismatch || passphrase.length < 12}
                    >
                        <Lock className='k-icon k-icon--sm' />
                        {en.newPassphrase.submit}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <FormField
                    label={en.newPassphrase.current}
                    htmlFor={`${id}-current`}
                    error={
                        change.error && !(change.error instanceof Error && change.error.name === 'StepUpCancelled')
                            ? errorText(change.error)
                            : undefined
                    }
                >
                    <input
                        id={`${id}-current`}
                        className='k-input'
                        type='password'
                        autoComplete='current-password'
                        autoFocus
                        value={current}
                        onChange={(e) => setCurrent(e.target.value)}
                    />
                </FormField>
                <FormField
                    label={en.newPassphrase.new}
                    htmlFor={`${id}-new`}
                    error={short && en.newPassphrase.tooShort}
                >
                    <input
                        id={`${id}-new`}
                        className='k-input'
                        type='password'
                        autoComplete='new-password'
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                    />
                </FormField>
                <FormField
                    label={en.passphrase.confirm}
                    htmlFor={`${id}-again`}
                    error={mismatch && en.passphrase.mismatch}
                >
                    <input
                        id={`${id}-again`}
                        className='k-input'
                        type='password'
                        autoComplete='new-password'
                        value={again}
                        onChange={(e) => setAgain(e.target.value)}
                    />
                </FormField>
                <p className='k-callout'>
                    <Info className='k-icon' />
                    <span>
                        <strong>{en.newPassphrase.newKey}</strong> {en.newPassphrase.dialog}
                    </span>
                </p>
            </div>
        </DialogFrame>
    )
}
