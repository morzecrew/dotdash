import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {
    Archive,
    Check,
    ClipboardPaste,
    FilePenLine,
    KeyRound,
    PlugZap,
    Plus,
    RefreshCw,
    Rocket,
    Server,
    Sparkles,
} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {backupsQuery} from '@/features/backups/api'
import {KitMaker} from '@/features/backups/BackupsSettings'
import {devicesQuery} from '@/features/devices/api'
import {machinesQuery} from '@/features/machines/api'
import {AddMachineDialog, useChoices} from '@/features/machines/MachineEdit'
import {TakeOverDialog, useTakeOverInstead} from '@/features/machines/Tickets'
import {errorText} from '@/shared/api/client'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button, buttonClass} from '@/shared/ui/Button'
import {Code} from '@/shared/ui/Code'
import {FormField} from '@/shared/ui/FormField'
import {HealthLine} from '@/shared/ui/HealthLine'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {SecretField} from '@/shared/ui/SecretField'
import {toast} from '@/shared/ui/Toast'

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
    const save = useAuthorityEdit((creds: string | undefined) => setBucket(target.trim(), creds), t.saved)
    const test = useMutation({mutationFn: testBucket, onError: notifyError})
    return (
        <form
            className='k-fields'
            onSubmit={(e) => {
                e.preventDefault()
                save.mutate(undefined)
            }}
        >
            <FormField
                label={t.target}
                info={t.bucketDescription}
                htmlFor={id}
                error={save.error ? errorText(save.error) : undefined}
            >
                <input
                    id={id}
                    className='k-input font-mono text-[13px]'
                    value={target}
                    placeholder={t.targetPlaceholder}
                    pattern='[a-z0-9]+://\S+'
                    required
                    onChange={(e) => setTarget(e.target.value)}
                />
            </FormField>
            <SecretField
                multiline
                label={t.credential}
                hint={t.credentialHint}
                kept={authority.credentials}
                onSave={(creds) => save.mutateAsync(creds)}
                onDrop={() => save.mutate('')}
                dropLabel={t.dropCredential}
            />
            <div className='flex flex-wrap items-center gap-2'>
                <Button
                    type='submit'
                    variant='primary'
                    size='sm'
                    loading={save.isPending}
                >
                    {t.save}
                </Button>
                <Button
                    size='sm'
                    disabled={!authority.target}
                    loading={test.isPending}
                    onClick={() => test.mutate()}
                >
                    <PlugZap className='k-icon k-icon--sm' />
                    {t.test}
                </Button>
                {test.data && (
                    <span
                        role='status'
                        className={test.data.ok ? 'k-t-meta' : 'k-t-meta k-status--warn'}
                    >
                        {test.data.said}
                    </span>
                )}
            </div>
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
            <KeyValueList
                items={[
                    {label: t.publicKey, value: <Code value={authority.public_key} />},
                    {label: t.recipient, value: <Code value={authority.recipient} />},
                ]}
            />
        )
    return (
        <div className='k-fields'>
            <p className='k-t-meta'>{t.authorityDescription}</p>
            {pasting ? (
                <form
                    className='k-fields'
                    onSubmit={(e) => {
                        e.preventDefault()
                        make.mutate({key, identity})
                    }}
                >
                    <FormField
                        label={t.signingKey}
                        htmlFor={`${id}-key`}
                    >
                        <textarea
                            id={`${id}-key`}
                            className='st-textarea'
                            rows={3}
                            value={key}
                            required
                            spellCheck={false}
                            autoComplete='off'
                            onChange={(e) => setKey(e.target.value)}
                        />
                    </FormField>
                    <FormField
                        label={t.identity}
                        htmlFor={`${id}-identity`}
                        error={make.error ? errorText(make.error) : undefined}
                    >
                        <input
                            id={`${id}-identity`}
                            type='password'
                            className='k-input font-mono text-[13px]'
                            value={identity}
                            required
                            autoComplete='off'
                            onChange={(e) => setIdentity(e.target.value)}
                        />
                    </FormField>
                    <div className='flex gap-2'>
                        <Button
                            type='submit'
                            variant='primary'
                            size='sm'
                            loading={make.isPending}
                        >
                            <KeyRound className='k-icon k-icon--sm' />
                            {t.pasteSubmit}
                        </Button>
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => setPasting(false)}
                        >
                            {en.common.cancel}
                        </Button>
                    </div>
                </form>
            ) : (
                <div className='flex flex-wrap gap-2'>
                    <Button
                        variant='primary'
                        size='sm'
                        disabled={!authority.target}
                        loading={make.isPending}
                        onClick={() => make.mutate(undefined)}
                    >
                        <Sparkles className='k-icon k-icon--sm' />
                        {t.generate}
                    </Button>
                    <Button
                        size='sm'
                        disabled={!authority.target}
                        onClick={() => setPasting(true)}
                    >
                        <ClipboardPaste className='k-icon k-icon--sm' />
                        {t.paste}
                    </Button>
                    {make.error && !pasting && <span className='k-error'>{errorText(make.error)}</span>}
                </div>
            )}
        </div>
    )
}

function Choice({
    icon: Icon,
    title,
    line,
    children,
}: {
    icon: typeof Server
    title: string
    line: ReactNode
    children?: ReactNode
}) {
    return (
        <div className='fr-choice'>
            <Icon className='k-icon' />
            <div className='fr-step__main'>
                <span className='fr-step__title'>{title}</span>
                <span className='fr-step__meta'>{line}</span>
            </div>
            {children ?? <span />}
        </div>
    )
}

type Step = {title: string; line: ReactNode; done: boolean; summary?: ReactNode; body: ReactNode; to?: '/apply'}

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
    const {from, instead} = useTakeOverInstead()
    const id = useId()
    const ready = !!authority.public_key && !!authority.recipient
    const joined = machines.filter((m) => m.joined)
    const steps: Step[] = [
        {
            title: t.bucket,
            line: t.bucketLine,
            done: !!authority.target,
            summary: (
                <>
                    <Code value={authority.target ?? ''} />
                    {authority.credentials && ` · ${t.credentialKeptShort}`}
                </>
            ),
            body: <BucketForm authority={authority} />,
        },
        {
            title: t.authority,
            line: t.authorityLine,
            done: ready,
            summary: (
                <>
                    <span className='k-code'>
                        <span
                            data-testid='authority-public'
                            className='k-code__text'
                        >
                            {authority.public_key}
                        </span>
                    </span>
                    {` · ${t.sealed}`}
                </>
            ),
            body: <AuthorityForm authority={authority} />,
        },
        {
            title: t.kit,
            line: t.kitLine,
            done: !!recovery,
            summary: recovery && (
                <>
                    {t.kitTo} <Code value={recovery}>{`${recovery.slice(0, 8)}…${recovery.slice(-5)}`}</Code>
                </>
            ),
            body: (
                <div className='flex flex-wrap gap-2'>
                    <KitMaker />
                </div>
            ),
        },
        {
            title: en.nav.machines,
            line: joined.length ? `${t.machinesLine} · ${t.joined(joined.length)}` : t.machinesLine,
            done: joined.length > 0,
            summary: t.joined(joined.length),
            body: (
                <>
                    <Choice
                        icon={RefreshCw}
                        title={t.takeOver}
                        line={t.takeOverDescription}
                    >
                        {ready && (
                            <TakeOverDialog
                                key={from?.n}
                                choices={choices}
                                from={from}
                            />
                        )}
                    </Choice>
                    <Choice
                        icon={Plus}
                        title={t.fresh}
                        line={t.freshDescription}
                    >
                        {ready && <AddMachineDialog onTakeOver={instead} />}
                    </Choice>
                    <Choice
                        icon={Archive}
                        title={t.restore}
                        line={t.restoreDescription}
                    />
                    {joined.map((m) => (
                        <Choice
                            key={m.name}
                            icon={Server}
                            title={t.joinedOne(m.name)}
                            line={[m.kind, m.facts_at && t.factsIn(ago(m.facts_at))].filter(Boolean).join(' · ')}
                        >
                            <Link
                                to='/machines/$name'
                                params={{name: m.name}}
                                className={buttonClass({variant: 'ghost', size: 'sm'})}
                            >
                                {t.open}
                            </Link>
                        </Choice>
                    ))}
                </>
            ),
        },
        {
            title: en.nav.devices,
            line: t.devicesLine,
            done: devices.length > 0,
            summary: t.devicesDone(devices.length),
            body: (
                <Choice
                    icon={Plus}
                    title={t.freshAction}
                    line={t.devicesLine}
                >
                    <Link
                        to='/devices'
                        className={buttonClass({size: 'sm'})}
                    >
                        {t.openDevices}
                    </Link>
                </Choice>
            ),
        },
        {
            title: t.publish,
            line: t.publishDescription,
            done: published(machines),
            to: '/apply',
            body: (
                <Choice
                    icon={FilePenLine}
                    title={t.publish}
                    line={t.publishDescription}
                >
                    <Link
                        to='/apply'
                        className={buttonClass({variant: 'primary', size: 'sm'})}
                    >
                        {t.publishAction}
                    </Link>
                </Choice>
            ),
        },
    ]
    const done = steps.filter((s) => s.done).length
    const current = steps.findIndex((s) => !s.done)
    const [open, toggle] = useOpenSteps(current)
    return (
        <>
            <HealthLine
                icon={Rocket}
                title={t.title}
                parts={[t.progress(done, steps.length), t.becomes]}
            />
            <div className='fr-progress'>
                <div
                    className='k-bar'
                    role='img'
                    aria-label={t.stepsDone(done, steps.length)}
                >
                    {steps.map((s, i) => (
                        <span
                            key={s.title}
                            className={i < done ? 'k-bar__seg k-bar__seg--accent' : 'k-bar__seg'}
                            style={{flex: 1}}
                        />
                    ))}
                </div>
                {current >= 0 && <span className='k-t-meta'>{t.next(steps[current]?.title ?? '')}</span>}
            </div>
            <section
                className='k-card'
                aria-label={t.steps}
            >
                <ol className='k-rows'>
                    {steps.map((step, i) => {
                        const body = `${id}-${i}`
                        const isOpen = open.has(i)
                        const state = step.done
                            ? 'fr-step fr-step--done'
                            : i === current
                              ? 'fr-step fr-step--now'
                              : 'fr-step'
                        return (
                            <li
                                key={step.title}
                                className={state}
                            >
                                <span
                                    className='fr-step__mark'
                                    aria-label={step.done ? t.done : i === current ? t.now(i + 1) : t.todo(i + 1)}
                                >
                                    {step.done ? <Check className='k-icon' /> : i + 1}
                                </span>
                                <div className='fr-step__main'>
                                    <h3 className='fr-step__title'>{step.title}</h3>
                                    <span className='fr-step__meta k-truncate'>
                                        {step.done && step.summary ? step.summary : step.line}
                                    </span>
                                </div>
                                {step.to && !step.done ? (
                                    <Link
                                        to={step.to}
                                        className={buttonClass({variant: 'ghost', size: 'sm'})}
                                    >
                                        {t.publishAction}
                                    </Link>
                                ) : (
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
                                )}
                                <div
                                    id={body}
                                    className={i >= 3 ? 'fr-step__open fr-step__open--choices' : 'fr-step__open'}
                                    hidden={!isOpen}
                                >
                                    {step.body}
                                </div>
                            </li>
                        )
                    })}
                </ol>
            </section>
        </>
    )
}
