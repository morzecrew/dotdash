import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Field,
    FieldError,
    FieldHint,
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
import {useId, useState, type ReactNode} from 'react'

import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'

import {draftChanged, networkQuery, saveNetwork, type NetworkEdit, type NetworkView} from './api'

const t = en.network

type Form = Omit<NetworkEdit, 'cdn_extra'> & {cdn_extra: string}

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

function Setting({
    label,
    hint,
    htmlFor,
    children,
}: {
    label: string
    hint: string
    htmlFor?: string
    children: ReactNode
}) {
    return (
        <div className='flex flex-wrap items-start justify-between gap-x-6 gap-y-2'>
            <div className='flex max-w-xl min-w-0 flex-col gap-0.5'>
                <Label htmlFor={htmlFor}>{label}</Label>
                <span className='text-xs text-(--mz-text-dim)'>{hint}</span>
            </div>
            {children}
        </div>
    )
}

/** Settings → Network: what every document shares, to the draft, and the manager's own, at once. */
export function NetworkSettings() {
    const network = useSuspenseQuery(networkQuery).data
    const id = useId()
    const [edited, setEdited] = useState<Form | null>(null)
    const f = edited ?? form(network)
    const set = (change: Partial<Form>) => setEdited({...f, ...change})
    const cdnExtra = parseCdnExtra(f.cdn_extra)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => saveNetwork({...f, cdn_extra: cdnExtra ?? null}),
        onSuccess: async () => {
            await draftChanged(queryClient)
            setEdited(null)
            toast({title: en.common.saved, tone: 'success'})
        },
    })

    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                if (cdnExtra !== undefined) save.mutate()
            }}
        >
            <SectionHeader
                title={en.settings.network}
                description={t.description}
                meta={
                    <>
                        <Badge variant='outline'>{t.revision(network.revision)}</Badge>
                        <Badge
                            variant='outline'
                            className='font-mono'
                            title={t.target}
                        >
                            {network.target ?? t.noTarget}
                        </Badge>
                    </>
                }
                actions={
                    <Button
                        type='submit'
                        disabled={!edited || cdnExtra === undefined}
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </Button>
                }
            />
            <Card>
                <CardHeader>
                    <CardTitle>{t.draftSection}</CardTitle>
                    <CardDescription>{t.draftHint}</CardDescription>
                </CardHeader>
                <CardContent className='flex flex-col gap-5'>
                    <Setting
                        label={t.subscription}
                        hint={t.subscriptionHint}
                        htmlFor={`${id}-sub`}
                    >
                        <Switch
                            id={`${id}-sub`}
                            checked={f.subscription}
                            onCheckedChange={(subscription) => set({subscription})}
                        />
                    </Setting>
                    <Setting
                        label={t.ipv6}
                        hint={t.ipv6Hint}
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
                    </Setting>
                    <Setting
                        label={t.direct}
                        hint={t.directHint}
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
                    </Setting>
                    <Setting
                        label={t.refresh}
                        hint={t.refreshHint}
                        htmlFor={`${id}-refresh`}
                    >
                        <Input
                            id={`${id}-refresh`}
                            className='w-48'
                            type='number'
                            min={1}
                            max={24}
                            step={1}
                            placeholder={t.servers}
                            value={f.subscription_refresh ?? ''}
                            end={<span className='text-xs text-(--mz-text-dim)'>{t.hours}</span>}
                            onChange={(e) =>
                                set({subscription_refresh: e.target.value === '' ? null : Number(e.target.value)})
                            }
                        />
                    </Setting>
                    <Setting
                        label={t.holdUpdates}
                        hint={t.holdUpdatesHint}
                        htmlFor={`${id}-hold`}
                    >
                        <Switch
                            id={`${id}-hold`}
                            checked={!!f.hold_updates}
                            onCheckedChange={(hold_updates) => set({hold_updates})}
                        />
                    </Setting>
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
                        return (
                            <Setting
                                key={kind}
                                label={t.kindRelease[kind]}
                                hint={t.kindReleaseHint}
                                htmlFor={`${id}-${key}`}
                            >
                                <select
                                    id={`${id}-${key}`}
                                    className='mz-input w-64'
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
                            </Setting>
                        )
                    })}
                    <Field>
                        <Label htmlFor={`${id}-cdn`}>{t.cdnExtra}</Label>
                        <Textarea
                            id={`${id}-cdn`}
                            className='font-mono text-xs'
                            rows={4}
                            value={f.cdn_extra}
                            placeholder='{"edge.example.net": {"uplinkHTTPMethod": "GET"}}'
                            aria-invalid={cdnExtra === undefined}
                            onChange={(e) => set({cdn_extra: e.target.value})}
                        />
                        {cdnExtra === undefined ? (
                            <FieldError>{t.cdnExtraInvalid}</FieldError>
                        ) : (
                            <FieldHint>{t.cdnExtraHint}</FieldHint>
                        )}
                    </Field>
                </CardContent>
            </Card>
            <Card>
                <CardHeader>
                    <CardTitle>{t.managerSection}</CardTitle>
                    <CardDescription>{t.managerHint}</CardDescription>
                </CardHeader>
                <CardContent className='flex flex-col gap-5'>
                    <Setting
                        label={t.autoApply}
                        hint={t.autoApplyHint}
                        htmlFor={`${id}-auto`}
                    >
                        <Switch
                            id={`${id}-auto`}
                            checked={f.auto_apply}
                            onCheckedChange={(auto_apply) => set({auto_apply})}
                        />
                    </Setting>
                    <Setting
                        label={t.validDays}
                        hint={t.validDaysHint}
                        htmlFor={`${id}-days`}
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
                    </Setting>
                    <Setting
                        label={t.observeEvery}
                        hint={t.observeEveryHint}
                        htmlFor={`${id}-every`}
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
                    </Setting>
                </CardContent>
            </Card>
            <FormError error={save.error} />
        </form>
    )
}
