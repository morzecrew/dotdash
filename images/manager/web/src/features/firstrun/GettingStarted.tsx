import {
    Alert,
    AlertDescription,
    Button,
    Card,
    CardContent,
    Field,
    InfoTip,
    Input,
    Label,
    Progress,
    Textarea,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {Check, ClipboardPaste, FilePenLine, KeyRound, PlugZap, Sparkles} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {backupsQuery} from '@/features/backups/api'
import {KitMaker} from '@/features/backups/BackupsSettings'
import {devicesQuery} from '@/features/devices/api'
import {machinesQuery} from '@/features/machines/api'
import {AddMachineDialog, useChoices} from '@/features/machines/MachineEdit'
import {TakeOverDialog} from '@/features/machines/Tickets'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'

import {authorityQuery, makeAuthority, published, setBucket, testBucket, type Authority} from './api'

const t = en.start

/** The authority's view as an edit returned it, into the cache every step reads. */
function useAuthorityEdit<T>(run: (arg: T) => Promise<Authority>, done: string) {
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    return useMutation({
        mutationFn: (arg: T) => stepUp(() => run(arg)),
        onSuccess: (view) => {
            queryClient.setQueryData(authorityQuery.queryKey, view)
            void queryClient.invalidateQueries({queryKey: ['draft']})
            toast({title: done, tone: 'success'})
        },
    })
}

function BucketForm({authority}: {authority: Authority}) {
    const id = useId()
    const [target, setTarget] = useState(authority.target ?? '')
    const [credentials, setCredentials] = useState('')
    const save = useAuthorityEdit((creds: string | undefined) => setBucket(target.trim(), creds), t.saved)
    const test = useMutation({mutationFn: testBucket, onError: notifyError})
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate(credentials || undefined, {onSuccess: () => setCredentials('')})
            }}
        >
            <Field>
                <span className='flex items-center gap-1.5'>
                    <Label htmlFor={id}>{t.target}</Label>
                    <InfoTip about={t.target}>{t.bucketDescription}</InfoTip>
                </span>
                <Input
                    id={id}
                    className='font-mono text-xs'
                    value={target}
                    placeholder={t.targetPlaceholder}
                    pattern='[a-z0-9]+://\S+'
                    required
                    onChange={(e) => setTarget(e.target.value)}
                />
            </Field>
            <CredentialField
                label={t.credential}
                hint={t.credentialHint}
                kept={authority.credentials}
                keptHint={t.credentialKept}
                value={credentials}
                onChange={setCredentials}
                onDrop={() => save.mutate('')}
                dropLabel={t.dropCredential}
            />
            <FormError error={save.error} />
            <div className='flex flex-wrap gap-2'>
                <Button
                    type='submit'
                    loading={save.isPending}
                >
                    {t.save}
                </Button>
                <Button
                    type='button'
                    variant='secondary'
                    disabled={!authority.target}
                    loading={test.isPending}
                    onClick={() => test.mutate()}
                >
                    <PlugZap />
                    {t.test}
                </Button>
            </div>
            {test.data && (
                <Alert
                    tone={test.data.ok ? 'success' : 'warning'}
                    live
                >
                    <AlertDescription>{test.data.said}</AlertDescription>
                </Alert>
            )}
        </form>
    )
}

function AuthorityForm({authority}: {authority: Authority}) {
    const id = useId()
    const [pasting, setPasting] = useState(false)
    const [key, setKey] = useState('')
    const [identity, setIdentity] = useState('')
    const make = useAuthorityEdit(
        (pasted: {key: string; identity: string} | undefined) => makeAuthority(pasted),
        t.made,
    )
    if (authority.public_key && authority.recipient)
        return (
            <KeyValueList>
                <KeyValue label={t.publicKey}>
                    <code className='font-mono text-xs break-all'>{authority.public_key}</code>
                </KeyValue>
                <KeyValue label={t.recipient}>
                    <code className='font-mono text-xs break-all'>{authority.recipient}</code>
                </KeyValue>
            </KeyValueList>
        )
    return (
        <div className='flex flex-col gap-4'>
            <p className='text-xs text-(--mz-text-dim)'>{t.authorityDescription}</p>
            {pasting ? (
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        make.mutate({key, identity})
                    }}
                >
                    <Field>
                        <Label htmlFor={`${id}-key`}>{t.signingKey}</Label>
                        <Textarea
                            id={`${id}-key`}
                            className='font-mono text-xs'
                            rows={3}
                            value={key}
                            required
                            spellCheck={false}
                            autoComplete='off'
                            onChange={(e) => setKey(e.target.value)}
                        />
                    </Field>
                    <Field>
                        <Label htmlFor={`${id}-identity`}>{t.identity}</Label>
                        <Input
                            id={`${id}-identity`}
                            type='password'
                            className='font-mono text-xs'
                            value={identity}
                            required
                            autoComplete='off'
                            onChange={(e) => setIdentity(e.target.value)}
                        />
                    </Field>
                    <div className='flex gap-2'>
                        <Button
                            type='submit'
                            loading={make.isPending}
                        >
                            <KeyRound />
                            {t.pasteSubmit}
                        </Button>
                        <Button
                            type='button'
                            variant='ghost'
                            onClick={() => setPasting(false)}
                        >
                            {en.common.cancel}
                        </Button>
                    </div>
                </form>
            ) : (
                <div className='flex flex-wrap gap-2'>
                    <Button
                        disabled={!authority.target}
                        loading={make.isPending}
                        onClick={() => make.mutate(undefined)}
                    >
                        <Sparkles />
                        {t.generate}
                    </Button>
                    <Button
                        variant='secondary'
                        disabled={!authority.target}
                        onClick={() => setPasting(true)}
                    >
                        <ClipboardPaste />
                        {t.paste}
                    </Button>
                </div>
            )}
            <FormError error={make.error} />
        </div>
    )
}

function Path({title, description, children}: {title: string; description: string; children?: ReactNode}) {
    return (
        <div className='flex flex-col gap-2 rounded-lg border border-(--mz-border) p-3'>
            <span className='text-sm font-medium'>{title}</span>
            <p className='flex-1 text-xs text-(--mz-text-dim)'>{description}</p>
            {children && <div className='flex flex-wrap gap-2'>{children}</div>}
        </div>
    )
}

type Step = {title: string; line: ReactNode; done: boolean; summary?: ReactNode; body: ReactNode}

/** Which steps are open: the current one, and each that was current since, until it is closed. */
function useOpenSteps(current: number) {
    const [open, setOpen] = useState(() => new Set([current]))
    const [seen, setSeen] = useState(current)
    if (current !== seen) {
        setSeen(current)
        setOpen((o) => new Set(o).add(current))
    }
    const toggle = (i: number) =>
        setOpen((o) => {
            const next = new Set(o)
            if (!next.delete(i)) next.add(i)
            return next
        })
    return [open, toggle] as const
}

/**
 * Until the first Publish: the bucket, the authority, the recovery kit, the machines, the devices, then Publish. Each
 * step's form stays mounted while closed: a kit just made to a new identity shows it in the kit's dialog, once.
 */
export function SetupChecklist() {
    const authority = useSuspenseQuery(authorityQuery).data
    const recovery = useSuspenseQuery(backupsQuery).data.recovery
    const machines = useSuspenseQuery(machinesQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const choices = useChoices()
    const id = useId()
    const ready = !!authority.public_key && !!authority.recipient
    const joined = machines.filter((m) => m.joined).length
    const steps: Step[] = [
        {
            title: t.bucket,
            line: t.bucketLine,
            done: !!authority.target,
            summary: <code className='font-mono'>{authority.target}</code>,
            body: <BucketForm authority={authority} />,
        },
        {
            title: t.authority,
            line: t.authorityLine,
            done: ready,
            summary: (
                <code
                    data-testid='authority-public'
                    className='font-mono'
                >
                    {authority.public_key}
                </code>
            ),
            body: <AuthorityForm authority={authority} />,
        },
        {
            title: t.kit,
            line: t.kitLine,
            done: !!recovery,
            summary: <code className='font-mono'>{recovery}</code>,
            body: <KitMaker />,
        },
        {
            title: en.nav.machines,
            line: t.machinesLine,
            done: joined > 0,
            summary: t.joined(joined),
            body: (
                <div className='grid gap-3 lg:grid-cols-3'>
                    <Path
                        title={t.takeOver}
                        description={t.takeOverDescription}
                    >
                        {ready && <TakeOverDialog choices={choices} />}
                    </Path>
                    <Path
                        title={t.fresh}
                        description={t.freshDescription}
                    >
                        {ready && <AddMachineDialog />}
                    </Path>
                    <Path
                        title={t.restore}
                        description={t.restoreDescription}
                    />
                </div>
            ),
        },
        {
            title: en.nav.devices,
            line: t.devicesLine,
            done: devices.length > 0,
            summary: t.devicesDone(devices.length),
            body: (
                <Button
                    asChild
                    variant='secondary'
                    className='w-fit'
                >
                    <Link to='/devices'>{t.freshAction}</Link>
                </Button>
            ),
        },
        {
            title: t.publish,
            line: t.publishDescription,
            done: published(machines),
            body: (
                <Button
                    asChild
                    className='w-fit'
                >
                    <Link to='/apply'>
                        <FilePenLine />
                        {t.publishAction}
                    </Link>
                </Button>
            ),
        },
    ]
    const done = steps.filter((s) => s.done).length
    const current = steps.findIndex((s) => !s.done)
    const [open, toggle] = useOpenSteps(current)
    return (
        <Card>
            <CardContent className='flex flex-col gap-4'>
                <div className='flex flex-col gap-2'>
                    <h2 className='text-base font-semibold'>{t.title}</h2>
                    <span className='text-xs text-(--mz-text-dim)'>{t.progress(done, steps.length)}</span>
                    <Progress
                        value={done}
                        max={steps.length}
                        aria-label={t.title}
                    />
                </div>
                <ol className='flex flex-col'>
                    {steps.map((step, i) => {
                        const body = `${id}-${i}`
                        const isOpen = open.has(i)
                        return (
                            <li
                                key={step.title}
                                className='flex gap-3 py-3 not-last:border-b not-last:border-(--mz-border)'
                            >
                                <span
                                    className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                                        step.done
                                            ? 'bg-(--mz-success) text-(--mz-success-fg)'
                                            : i === current
                                              ? 'bg-(--mz-primary) text-(--mz-primary-fg)'
                                              : 'bg-(--mz-well) text-(--mz-text-dim)'
                                    }`}
                                >
                                    {step.done ? <Check className='size-3.5' /> : i + 1}
                                    <span className='sr-only'>{step.done ? t.done : t.todo}</span>
                                </span>
                                <div className='flex min-w-0 flex-1 flex-col gap-3'>
                                    <div className='flex items-start justify-between gap-3'>
                                        <div className='flex min-w-0 flex-col'>
                                            <h3 className='text-sm font-medium'>{step.title}</h3>
                                            <span className='truncate text-xs text-(--mz-text-dim)'>
                                                {step.done && step.summary ? step.summary : step.line}
                                            </span>
                                        </div>
                                        <Button
                                            variant='ghost'
                                            size='sm'
                                            aria-expanded={isOpen}
                                            aria-controls={body}
                                            onClick={() => toggle(i)}
                                        >
                                            {isOpen ? t.close : step.done ? t.change : t.open}
                                            <span className='sr-only'>: {step.title}</span>
                                        </Button>
                                    </div>
                                    <div
                                        id={body}
                                        hidden={!isOpen}
                                    >
                                        {step.body}
                                    </div>
                                </div>
                            </li>
                        )
                    })}
                </ol>
            </CardContent>
        </Card>
    )
}
