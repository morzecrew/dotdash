import {
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    FieldError,
    InfoTip,
    Input,
    Label,
    SectionHeader,
    Switch,
    Textarea,
    ToggleGroup,
    ToggleGroupItem,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {useId, useState, type ReactNode} from 'react'

import {machinesQuery} from '@/features/machines/api'
import {ownRelease, releases} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'
import {KeyValue, KeyValueList} from '@/shared/ui/KeyValue'
import {StatusText} from '@/shared/ui/status'

import {draftChanged, networkQuery, saveNetwork, type NetworkEdit, type NetworkView} from './api'

const t = en.network

type Form = Omit<NetworkEdit, 'cdn_extra'> & {cdn_extra: string}
type Key = keyof Form

const form = (n: NetworkView): Form => ({
    subscription: n.subscription,
    ipv6: n.ipv6,
    direct: n.direct,
    subscription_refresh: n.subscription_refresh,
    hold_updates: n.hold_updates,
    server_release: n.server_release,
    relay_release: n.relay_release,
    canary_release: n.canary_release,
    cdn_extra: n.cdn_extra ? JSON.stringify(n.cdn_extra, null, 2) : '',
    auto_apply: n.auto_apply,
    valid_days: n.valid_days,
    observe_every: n.observe_every,
})

/** The manager's own settings: they take effect when saved. The rest go to the draft and out with Publish. */
const AT_ONCE = new Set<Key>(['auto_apply', 'valid_days', 'observe_every'])

/** cdn_extra as typed: null when empty, the object when it is one of objects, undefined when it is not. */
export function parseCdnExtra(text: string): NetworkEdit['cdn_extra'] | undefined {
    if (!text.trim()) return null
    try {
        const value: unknown = JSON.parse(text)
        const isObject = (v: unknown): v is Record<string, unknown> =>
            typeof v === 'object' && v !== null && !Array.isArray(v)
        if (isObject(value) && Object.values(value).every(isObject))
            return value as NonNullable<NetworkEdit['cdn_extra']>
    } catch {
        // Not JSON: refused below.
    }
    return undefined
}

const KINDS = ['server', 'relay', 'canary'] as const

const DIRECT = {on: true, off: false, servers: null} as const
const directKey = (direct: boolean | null) => (direct === null ? 'servers' : direct ? 'on' : 'off')

/**
 * One section's edits over the network document. It is saved whole, so the fields of other sections go back as the
 * service has them.
 */
function useNetworkForm() {
    const network = useSuspenseQuery(networkQuery).data
    const base = form(network)
    const [edits, setEdits] = useState<Partial<Form>>({})
    const f: Form = {...base, ...edits}
    const changed = (Object.keys(edits) as Key[]).filter((k) => edits[k] !== base[k])
    const cdnExtra = parseCdnExtra(f.cdn_extra)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => saveNetwork({...f, cdn_extra: cdnExtra ?? null}),
        onSuccess: async () => {
            await draftChanged(queryClient)
            setEdits({})
            toast({title: en.common.saved, tone: 'success'})
        },
    })
    return {
        network,
        f,
        cdnExtra,
        save,
        changed,
        set: (change: Partial<Form>) => setEdits((e) => ({...e, ...change})),
        discard: () => setEdits({}),
        edited: (k: Key) => changed.includes(k),
    }
}

type NetworkForm = ReturnType<typeof useNetworkForm>

/** A section's form, and the bar that saves it once something changed. */
function Section({
    title,
    description,
    form: n,
    children,
}: {
    title: string
    description?: string
    form: NetworkForm
    children: ReactNode
}) {
    const draft = n.changed.filter((k) => !AT_ONCE.has(k)).length
    const when = draft === n.changed.length ? t.toDraft : draft === 0 ? t.atOnce : null
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                if (n.cdnExtra !== undefined) n.save.mutate()
            }}
        >
            <SectionHeader
                title={title}
                description={description}
            />
            {children}
            <FormError error={n.save.error} />
            {n.changed.length > 0 && (
                <div
                    role='region'
                    aria-label={t.changes(n.changed.length)}
                    className='sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-(--mz-border) bg-(--mz-elevated) px-4 py-3 shadow-lg'
                >
                    <span className='flex-1 text-sm'>
                        <span className='font-medium'>{t.changes(n.changed.length)}</span>
                        {when && <span className='text-(--mz-text-dim)'> · {when}</span>}
                    </span>
                    <Button
                        type='button'
                        variant='ghost'
                        onClick={n.discard}
                    >
                        {t.discard}
                    </Button>
                    <Button
                        type='submit'
                        disabled={n.cdnExtra === undefined}
                        loading={n.save.isPending}
                    >
                        {en.common.save}
                    </Button>
                </div>
            )}
        </form>
    )
}

/** When a setting takes effect: with the next Publish, or once saved. */
function When({now}: {now?: boolean}) {
    return (
        <span
            className='rounded-md border border-(--mz-border) px-1.5 text-[11px] leading-5 text-(--mz-text-dim)'
            title={now ? t.nowTagInfo : t.publishTagInfo}
        >
            {now ? t.nowTag : t.publishTag}
            <span className='sr-only'>: {now ? t.nowTagInfo : t.publishTagInfo}</span>
        </span>
    )
}

/** A setting: its label and hint on the left; when it applies and its control on the right. */
function Row({
    label,
    info,
    htmlFor,
    now,
    edited,
    line,
    children,
}: {
    label: string
    info?: string
    htmlFor?: string
    now?: boolean
    edited?: boolean
    line?: ReactNode
    children: ReactNode
}) {
    return (
        <div className='flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 not-last:border-b not-last:border-(--mz-border)'>
            <div className='flex min-w-0 flex-col gap-0.5'>
                <span className='flex items-center gap-1.5'>
                    <Label htmlFor={htmlFor}>{label}</Label>
                    {info && <InfoTip about={label}>{info}</InfoTip>}
                    {edited && (
                        <StatusText
                            tone='info'
                            className='text-xs text-(--mz-text-dim)'
                        >
                            {t.edited}
                        </StatusText>
                    )}
                </span>
                {line && <span className='text-xs text-(--mz-text-dim)'>{line}</span>}
            </div>
            <div className='flex items-center gap-3'>
                <When now={now} />
                {children}
            </div>
        </div>
    )
}

const Rows = ({children}: {children: ReactNode}) => (
    <Card>
        <CardContent className='py-1'>{children}</CardContent>
    </Card>
)

/** Settings › General: what every machine and device shares, out with the next Publish. */
export function GeneralSettings() {
    const n = useNetworkForm()
    const {f, set} = n
    const id = useId()
    return (
        <Section
            title={en.settings.general}
            description={t.generalLine}
            form={n}
        >
            <Rows>
                <Row
                    label={t.subscription}
                    info={t.subscriptionHint}
                    htmlFor={`${id}-sub`}
                    edited={n.edited('subscription')}
                >
                    <Switch
                        id={`${id}-sub`}
                        checked={f.subscription}
                        onCheckedChange={(subscription) => set({subscription})}
                    />
                </Row>
                <Row
                    label={t.ipv6}
                    info={t.ipv6Hint}
                    edited={n.edited('ipv6')}
                >
                    <ToggleGroup
                        type='single'
                        appearance='segmented'
                        size='sm'
                        aria-label={t.ipv6}
                        value={f.ipv6}
                        onValueChange={(ipv6) => ipv6 && set({ipv6: ipv6 as Form['ipv6']})}
                    >
                        <ToggleGroupItem value='allow'>{t.allow}</ToggleGroupItem>
                        <ToggleGroupItem value='block'>{t.block}</ToggleGroupItem>
                    </ToggleGroup>
                </Row>
                <Row
                    label={t.direct}
                    info={t.directHint}
                    edited={n.edited('direct')}
                >
                    <ToggleGroup
                        type='single'
                        appearance='segmented'
                        size='sm'
                        aria-label={t.direct}
                        value={directKey(f.direct)}
                        onValueChange={(key) => key && set({direct: DIRECT[key as keyof typeof DIRECT]})}
                    >
                        <ToggleGroupItem value='on'>{t.on}</ToggleGroupItem>
                        <ToggleGroupItem value='off'>{t.off}</ToggleGroupItem>
                        <ToggleGroupItem value='servers'>{t.servers}</ToggleGroupItem>
                    </ToggleGroup>
                </Row>
                <Row
                    label={t.refresh}
                    info={t.refreshHint}
                    htmlFor={`${id}-refresh`}
                    edited={n.edited('subscription_refresh')}
                >
                    <Input
                        id={`${id}-refresh`}
                        className='w-32'
                        type='number'
                        min={1}
                        max={24}
                        step={1}
                        placeholder='6'
                        value={f.subscription_refresh ?? ''}
                        end={<span className='text-xs text-(--mz-text-dim)'>{t.hours}</span>}
                        onChange={(e) =>
                            set({subscription_refresh: e.target.value === '' ? null : Number(e.target.value)})
                        }
                    />
                </Row>
            </Rows>
        </Section>
    )
}

/** Settings › Updates: hold them all, each kind's release, and the machines that have their own. */
export function UpdatesSettings() {
    const n = useNetworkForm()
    const {f, set, network} = n
    const machines = useSuspenseQuery(machinesQuery).data
    const own = machines.filter((m) => ownRelease(m) !== null)
    const id = useId()
    return (
        <Section
            title={en.settings.updates}
            form={n}
        >
            <Card>
                <CardContent>
                    <Row
                        label={t.holdUpdates}
                        info={t.holdUpdatesHint}
                        htmlFor={`${id}-hold`}
                        edited={n.edited('hold_updates')}
                        line={t.holdUpdatesLine}
                    >
                        <Switch
                            id={`${id}-hold`}
                            checked={!!f.hold_updates}
                            onCheckedChange={(hold_updates) => set({hold_updates})}
                        />
                    </Row>
                </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle className='flex items-center gap-1.5'>
                        {t.byKind}
                        <InfoTip about={t.byKind}>{t.byKindHint}</InfoTip>
                    </CardTitle>
                </CardHeader>
                <CardContent className='pt-0'>
                    {KINDS.map((kind) => {
                        const key = `${kind}_release` as const
                        const value = f[key]
                        const versions = [
                            ...new Set(
                                [...(network.offered?.[kind] ?? []), value].filter(
                                    (v): v is string => !!v && v !== 'hold',
                                ),
                            ),
                        ]
                        const running = releases(machines.filter((m) => m.kind === kind))
                        return (
                            <Row
                                key={kind}
                                label={t.kindRelease[kind]}
                                htmlFor={`${id}-${key}`}
                                edited={n.edited(key)}
                                line={running.map(([v, count]) => t.onVersion(count, v)).join(' · ')}
                            >
                                <select
                                    id={`${id}-${key}`}
                                    className='mz-input w-56'
                                    value={value ?? ''}
                                    onChange={(e) => set({[key]: e.target.value || null})}
                                >
                                    <option value=''>{t.kindReleaseTimer}</option>
                                    <option value='hold'>{t.kindReleaseHold}</option>
                                    {versions.map((v) => (
                                        <option
                                            key={v}
                                            value={v}
                                        >
                                            {t.kindReleaseVersion(v)}
                                        </option>
                                    ))}
                                </select>
                            </Row>
                        )
                    })}
                </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle>{t.own}</CardTitle>
                    {own.length === 0 && <CardDescription>{t.ownNone}</CardDescription>}
                </CardHeader>
                {own.length > 0 && (
                    <CardContent className='pt-0'>
                        <ul className='flex flex-col'>
                            {own.map((m) => {
                                const release = ownRelease(m) ?? ''
                                return (
                                    <li
                                        key={m.name}
                                        className='flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2 text-sm not-last:border-b not-last:border-(--mz-border)'
                                    >
                                        <span className='flex min-w-0 flex-col'>
                                            <span className='font-medium'>{m.name}</span>
                                            <span className='text-xs text-(--mz-text-dim)'>
                                                {release === 'hold' ? t.ownHold : t.ownVersion(release)}
                                                {m.release && ` · ${m.release}`}
                                            </span>
                                        </span>
                                        <Link
                                            to='/machines/$name'
                                            params={{name: m.name}}
                                            className='text-sm text-(--mz-primary-text) hover:underline'
                                        >
                                            {t.changeOnPage}
                                            <span className='sr-only'>: {m.name}</span>
                                        </Link>
                                    </li>
                                )
                            })}
                        </ul>
                    </CardContent>
                )}
            </Card>
        </Section>
    )
}

/** Settings › Advanced: set once, then left alone. */
export function AdvancedSettings() {
    const n = useNetworkForm()
    const {f, set, network} = n
    const id = useId()
    return (
        <Section
            title={en.settings.advanced}
            description={t.advancedLine}
            form={n}
        >
            <Rows>
                <Row
                    label={t.autoApply}
                    info={t.autoApplyHint}
                    htmlFor={`${id}-auto`}
                    now
                    edited={n.edited('auto_apply')}
                >
                    <Switch
                        id={`${id}-auto`}
                        checked={f.auto_apply}
                        onCheckedChange={(auto_apply) => set({auto_apply})}
                    />
                </Row>
                <Row
                    label={t.validDays}
                    info={t.validDaysHint}
                    htmlFor={`${id}-days`}
                    now
                    edited={n.edited('valid_days')}
                >
                    <Input
                        id={`${id}-days`}
                        className='w-32'
                        type='number'
                        min={1}
                        max={365}
                        required
                        value={f.valid_days}
                        end={<span className='text-xs text-(--mz-text-dim)'>{t.days}</span>}
                        onChange={(e) => set({valid_days: Number(e.target.value)})}
                    />
                </Row>
                <Row
                    label={t.observeEvery}
                    info={t.observeEveryHint}
                    htmlFor={`${id}-every`}
                    now
                    edited={n.edited('observe_every')}
                >
                    <Input
                        id={`${id}-every`}
                        className='w-32'
                        type='number'
                        min={30}
                        max={3600}
                        required
                        value={f.observe_every}
                        end={<span className='text-xs text-(--mz-text-dim)'>{t.seconds}</span>}
                        onChange={(e) => set({observe_every: Number(e.target.value)})}
                    />
                </Row>
                <div className='flex flex-col gap-2 py-3'>
                    <span className='flex items-center justify-between gap-3'>
                        <span className='flex items-center gap-1.5'>
                            <Label htmlFor={`${id}-cdn`}>{t.cdnExtra}</Label>
                            <InfoTip about={t.cdnExtra}>{t.cdnExtraHint}</InfoTip>
                            {n.edited('cdn_extra') && (
                                <StatusText
                                    tone='info'
                                    className='text-xs text-(--mz-text-dim)'
                                >
                                    {t.edited}
                                </StatusText>
                            )}
                        </span>
                        <When />
                    </span>
                    <Textarea
                        id={`${id}-cdn`}
                        className='font-mono text-xs'
                        rows={4}
                        value={f.cdn_extra}
                        placeholder='{"edge.example.net": {"uplinkHTTPMethod": "GET"}}'
                        aria-invalid={n.cdnExtra === undefined}
                        onChange={(e) => set({cdn_extra: e.target.value})}
                    />
                    {n.cdnExtra === undefined && <FieldError>{t.cdnExtraInvalid}</FieldError>}
                </div>
            </Rows>
            <KeyValueList className='px-1'>
                <KeyValue label={t.bucket}>
                    {network.target && <code className='font-mono text-xs break-all'>{network.target}</code>}
                </KeyValue>
                <KeyValue label={t.revision}>{network.revision}</KeyValue>
            </KeyValueList>
        </Section>
    )
}
