import {cn} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {CircleArrowUp, CircleCheck, Info, Server} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {channelOf, kindLabel, machinesQuery, shownName, type Machine} from '@/features/machines/api'
import {HOURS, KIND_ICON, KINDS, outRelease, ownRelease, type Kind} from '@/features/overview/overview'
import {VersionBar} from '@/features/overview/VersionBar'
import {SaveBar, SettingsSection} from '@/features/settings/Section'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {CDN_THROUGH, SLOW_MS} from '@/shared/slow'
import {Button} from '@/shared/ui/Button'
import {Card, RowList, RowLink} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {FormField} from '@/shared/ui/FormField'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {StatusText} from '@/shared/ui/StatusText'
import {Switch} from '@/shared/ui/Switch'
import {toast} from '@/shared/ui/Toast'

import {asEdit, draftChanged, networkQuery, saveNetwork, type NetworkEdit, type NetworkView} from './api'
import {SyncHint} from './SyncHint'
import {CleanIpKey, IpapiKey} from '@/features/cleanip/CleanIpKey'
import {UpdateDialog} from './UpdateDialog'

const t = en.network

type Form = Omit<NetworkEdit, 'cdn_extra' | 'slow_ms' | 'cdn_through'> & {cdn_extra: string}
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
    utility_release: n.utility_release,
    app_release: n.app_release,
    through: n.through,
    cdn_extra: n.cdn_extra ? JSON.stringify(n.cdn_extra, null, 2) : '',
    auto_apply: n.auto_apply,
    valid_days: n.valid_days,
    observe_every: n.observe_every,
    update_minutes: n.update_minutes,
})

/** The manager's own settings: they take effect when saved. The rest go to the draft and out with Publish. */
const AT_ONCE = new Set<Key>(['auto_apply', 'valid_days', 'observe_every', 'update_minutes'])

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

type Direct = 'on' | 'off' | 'servers'
const DIRECT: Record<Direct, boolean | null> = {on: true, off: false, servers: null}
const directKey = (direct: boolean | null): Direct => (direct === null ? 'servers' : direct ? 'on' : 'off')

/**
 * One section's edits over the network document. It is saved whole, so the fields of other sections go back as the
 * service has them.
 */
function useNetworkForm() {
    const network = useSuspenseQuery(networkQuery).data
    const base = form(network)
    const [edits, setEdits] = useState<Partial<Form>>({})
    const f: Form = {...base, ...edits}
    // By value: through is a list.
    const changed = (Object.keys(edits) as Key[]).filter((k) => JSON.stringify(edits[k]) !== JSON.stringify(base[k]))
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
        base,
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

/** The section's rows as one form, and its save bar once something changed: where the changes go, by kind. */
function NetworkFormBar({form: n, children}: {form: NetworkForm; children: ReactNode}) {
    const later = n.changed.filter((k) => !AT_ONCE.has(k)).length
    const now = n.changed.length - later
    const says = now === 0 ? t.toPublish : later === 0 ? t.whenSaved : t.mixed(now, later)
    return (
        <form
            className='contents'
            onSubmit={(e) => {
                e.preventDefault()
                if (n.cdnExtra !== undefined) n.save.mutate()
            }}
        >
            {children}
            {n.changed.length > 0 && (
                <SaveBar
                    count={n.changed.length}
                    says={says}
                    error={n.cdnExtra === undefined ? t.cdnExtraInvalid : n.save.error && errorText(n.save.error)}
                    saving={n.save.isPending}
                    save={now === 0 ? t.saveToDraft : undefined}
                    onDiscard={n.discard}
                />
            )}
        </form>
    )
}

const onOff = (v: boolean) => (v ? t.on : t.off)
const Applies = ({lead, publish}: {lead: string; publish?: boolean}) => (
    <>
        {lead} <b>{publish ? t.publishWord : t.whenSavedWord}</b>.
    </>
)

/** Settings › General: what every machine and device shares, out with the next Publish; and the slow line. */
export function GeneralSettings() {
    const n = useNetworkForm()
    const {f, set, base} = n
    const id = useId()
    const was = (k: Key, text: string) => (n.edited(k) ? t.was(text) : undefined)
    const directs = {on: t.on, off: t.off, servers: t.servers}
    return (
        <SettingsSection
            title={en.settings.general}
            line={t.generalLine}
            applies={
                <Applies
                    lead={t.appliesDraft}
                    publish
                />
            }
            publish
        >
            <NetworkFormBar form={n}>
                <Card>
                    <div className='k-card__body st-rows'>
                        <FormField
                            row
                            label={t.subscription}
                            info={t.subscriptionHint}
                            htmlFor={`${id}-sub`}
                            changed={n.edited('subscription')}
                            line={was('subscription', onOff(base.subscription))}
                        >
                            <Switch
                                id={`${id}-sub`}
                                checked={f.subscription}
                                onCheckedChange={(subscription) => set({subscription})}
                            />
                        </FormField>
                        <FormField
                            row
                            label={t.ipv6}
                            info={t.ipv6Hint}
                            changed={n.edited('ipv6')}
                            line={was('ipv6', base.ipv6 === 'allow' ? t.allow : t.block)}
                        >
                            <SegmentedControl
                                aria-label={t.ipv6}
                                value={f.ipv6}
                                onChange={(ipv6) => set({ipv6})}
                                options={[
                                    {value: 'allow', label: t.allow},
                                    {value: 'block', label: t.block},
                                ]}
                            />
                        </FormField>
                        <FormField
                            row
                            label={t.direct}
                            info={t.directHint}
                            changed={n.edited('direct')}
                            line={was('direct', directs[directKey(base.direct)])}
                        >
                            <SegmentedControl
                                aria-label={t.direct}
                                value={directKey(f.direct)}
                                onChange={(key) => set({direct: DIRECT[key]})}
                                options={(['on', 'off', 'servers'] as const).map((value) => ({
                                    value,
                                    label: directs[value],
                                }))}
                            />
                        </FormField>
                        <FormField
                            row
                            label={t.refresh}
                            info={t.refreshHint}
                            htmlFor={`${id}-refresh`}
                            changed={n.edited('subscription_refresh')}
                            line={was(
                                'subscription_refresh',
                                base.subscription_refresh ? t.hoursN(base.subscription_refresh) : t.refreshOwn,
                            )}
                        >
                            <span className='st-num'>
                                <input
                                    id={`${id}-refresh`}
                                    className='k-input'
                                    type='number'
                                    min={1}
                                    max={24}
                                    step={1}
                                    placeholder='6'
                                    value={f.subscription_refresh ?? ''}
                                    onChange={(e) =>
                                        set({
                                            subscription_refresh: e.target.value === '' ? null : Number(e.target.value),
                                        })
                                    }
                                />
                                <span className='k-unit'>{t.hours}</span>
                            </span>
                        </FormField>
                    </div>
                </Card>
            </NetworkFormBar>
            <h3 className='st-sub'>
                {t.manager} <span>{t.managerLine}</span>
            </h3>
            <Card>
                <div className='k-card__body st-rows'>
                    <OwnNumber
                        field='slow_ms'
                        fallback={SLOW_MS}
                        min={50}
                        max={5000}
                        step={10}
                        unit={t.ms}
                        label={t.slow}
                        info={t.slowHint}
                        invalid={t.slowInvalid}
                        saved={t.slowSaved}
                    />
                    <OwnNumber
                        field='cdn_through'
                        fallback={CDN_THROUGH}
                        min={1}
                        max={100}
                        step={1}
                        unit={t.pct}
                        label={t.cdnThrough}
                        info={t.cdnThroughHint}
                        invalid={t.cdnThroughInvalid}
                        saved={t.cdnThroughSaved}
                    />
                </div>
            </Card>
        </SettingsSection>
    )
}

/**
 * A number of the manager's own, read by this UI alone (the default slow line, the CDN line), saved as soon as it is
 * left or Enter is pressed.
 */
function OwnNumber({
    field,
    fallback,
    min,
    max,
    step,
    unit,
    label,
    info,
    invalid,
    saved: said,
}: {
    field: 'slow_ms' | 'cdn_through'
    fallback: number
    min: number
    max: number
    step: number
    unit: string
    label: string
    info: string
    invalid: string
    saved: (n: number) => string
}) {
    const id = useId()
    const network = useSuspenseQuery(networkQuery).data
    const saved = network[field] ?? fallback
    const [typed, setTyped] = useState<string | null>(null)
    const value = typed ?? String(saved)
    const n = Number(value)
    const valid = value !== '' && Number.isInteger(n) && n >= min && n <= max
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => saveNetwork({...asEdit(network), [field]: n}),
        onSuccess: (view) => {
            queryClient.setQueryData(networkQuery.queryKey, view)
            setTyped(null)
            toast({title: said(n), tone: 'success'})
        },
        onError: notifyError,
    })
    const commit = () => {
        if (typed === null) return
        if (valid && n !== saved) save.mutate()
        else if (valid) setTyped(null)
    }
    return (
        <FormField
            row
            label={label}
            info={info}
            htmlFor={id}
            line={t.slowLine}
            error={!valid && invalid}
        >
            <span className='st-num'>
                <input
                    id={id}
                    className='k-input'
                    type='number'
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    aria-invalid={!valid}
                    onChange={(e) => setTyped(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => e.key === 'Enter' && commit()}
                />
                <span className='k-unit'>{unit}</span>
            </span>
        </FormField>
    )
}

type Line = Kind | 'utility' | 'app'
const releaseKey = (kind: Line) => `${kind}_release` as const

/**
 * Whether version, on kind's channel (the cover apps', any of the products they run: app.through), needs you: an
 * update ticket installs it.
 */
const needsYou = (network: NetworkView, kind: Line, version: string, products: string[]) =>
    (kind === 'app' ? products : [kind]).some((k) => {
        const newest = network.channels?.[k]?.newest
        return newest?.version === version && !newest.unattended
    })

/** Settings › Updates: what is out, what runs where, what happens if you do nothing, and who goes their own way. */
export function UpdatesSettings() {
    const n = useNetworkForm()
    const {f, set, network} = n
    const machines = useSuspenseQuery(machinesQuery).data
    const own = machines.filter((m) => ownRelease(m) !== null)
    const kinds = KINDS.filter((k) => machines.some((m) => m.kind === k))
    // acme-dns's and the cover apps' lines, once the manager follows one.
    const lines: Line[] = [...KINDS, ...(['utility', 'app'] as const).filter((k) => machines.some((m) => m.kind === k))]
    const apps = machines.filter((m) => m.kind === 'app')
    const products = [...new Set(apps.map(channelOf))]
    const [updating, setUpdating] = useState(false)
    return (
        <SettingsSection
            title={en.settings.updates}
            line={t.updatesLine}
            applies={
                <Applies
                    lead={t.updatesApplies}
                    publish
                />
            }
            publish
        >
            <ReleaseOut
                network={network}
                machines={machines}
                onUpdate={() => setUpdating(true)}
            />
            <UpdateDialog
                open={updating}
                onOpenChange={setUpdating}
            />
            {kinds.length > 0 && (
                <Card
                    title={t.whatRuns}
                    meta={t.machinesN(machines.filter((m) => kinds.includes(m.kind as Kind)).length)}
                >
                    {/* The cover apps last, on dotdash-utils' releases: a bar of their own. */}
                    {[...kinds, ...(apps.length ? (['app'] as const) : [])].map((kind) => {
                        const mine = machines.filter((m) => m.kind === kind)
                        return (
                            <div
                                key={kind}
                                className='up-kind'
                            >
                                <div className='up-kind__name'>
                                    <b>{t.kindRelease[kind]}</b>
                                    <span>{t.machinesN(mine.length)}</span>
                                </div>
                                <VersionBar
                                    machines={mine}
                                    network={network}
                                    names
                                    kinds={[kind]}
                                />
                            </div>
                        )
                    })}
                </Card>
            )}
            <NetworkFormBar form={n}>
                <Card
                    title={t.ifNothing}
                    meta={t.ifNothingMeta}
                    foot={
                        <>
                            <Info className='k-icon k-icon--sm' />
                            {t.scheduleFoot}
                        </>
                    }
                >
                    <div className='k-card__body st-rows'>
                        <FormField
                            row
                            label={t.holdEvery}
                            info={t.holdUpdatesHint}
                            htmlFor='hold-updates'
                            changed={n.edited('hold_updates')}
                            line={f.hold_updates ? <span className='k-status--warn'>{t.holdOn}</span> : t.holdOff}
                        >
                            <Switch
                                id='hold-updates'
                                checked={!!f.hold_updates}
                                onCheckedChange={(hold_updates) => set({hold_updates})}
                            />
                        </FormField>
                        {lines.map((kind) => {
                            const key = releaseKey(kind)
                            const value = f[key] ?? null
                            const through = f.through?.includes(kind) ?? false
                            // The release the manager names, on a line through it: no pin of yours.
                            const named = value && value !== 'hold' ? value : null
                            const pinned = through ? null : named
                            const dim = f.hold_updates ? 'k-disabled' : undefined
                            const line = pinned ? (
                                t.pinned(pinned)
                            ) : f.hold_updates ? (
                                t.heldWould(HOURS[kind])
                            ) : through && named && needsYou(network, kind, named, products) ? (
                                <span className='k-status--warn'>{t.throughNeedsYou(named)}</span>
                            ) : through ? (
                                f.auto_apply ? (
                                    t.throughSends(HOURS[kind], named)
                                ) : (
                                    t.throughDrafts(named)
                                )
                            ) : value === 'hold' ? (
                                t.stayLine
                            ) : (
                                t.nightlyAt(HOURS[kind])
                            )
                            const rest = (f.through ?? []).filter((k) => k !== kind)
                            return (
                                <FormField
                                    key={kind}
                                    row
                                    label={<span className={dim}>{t.kindRelease[kind]}</span>}
                                    changed={
                                        n.edited(key) ||
                                        (n.edited('through') && through !== n.base.through?.includes(kind))
                                    }
                                    line={<span className={dim}>{line}</span>}
                                >
                                    {pinned ? (
                                        <Button
                                            variant='ghost'
                                            size='sm'
                                            onClick={() => set({[key]: null} as Partial<Form>)}
                                        >
                                            {t.backToNightly}
                                        </Button>
                                    ) : (
                                        <SegmentedControl
                                            aria-label={t.kindRelease[kind]}
                                            className={f.hold_updates ? 'opacity-50' : undefined}
                                            value={through ? 'through' : value === 'hold' ? 'stay' : 'nightly'}
                                            onChange={(v) =>
                                                set({
                                                    through: v === 'through' ? [...rest, kind] : rest,
                                                    [key]: v === 'stay' ? 'hold' : v === 'through' ? named : null,
                                                } as Partial<Form>)
                                            }
                                            options={[
                                                {value: 'nightly', label: t.nightly},
                                                {value: 'through', label: t.through},
                                                {value: 'stay', label: t.stay},
                                            ]}
                                        />
                                    )}
                                </FormField>
                            )
                        })}
                    </div>
                </Card>
            </NetworkFormBar>
            {own.length > 0 && (
                <Card
                    title={t.own}
                    meta={t.ownMeta}
                >
                    <RowList>
                        {own.map((m) => {
                            const release = ownRelease(m) ?? ''
                            return (
                                <RowLink
                                    key={m.name}
                                    to='/machines/$name'
                                    params={{name: m.name}}
                                    icon={KIND_ICON[m.kind] ?? Server}
                                    title={shownName(m)}
                                    meta={
                                        release === 'hold' ? t.ownHold(m.release ?? t.notRead) : t.ownVersion(release)
                                    }
                                    end={t.changeOnPage}
                                />
                            )
                        })}
                    </RowList>
                </Card>
            )}
        </SettingsSection>
    )
}

/** The channel's tag, "stable" of oci://…/server:stable, for the kind whose newest this is. */
const channelName = (network: NetworkView, version?: string) =>
    network.channels?.[KINDS.find((k) => network.channels?.[k]?.newest?.version === version) ?? 'server']?.channel
        .split(':')
        .at(-1) ?? ''

const day = (at: number) => new Date(at * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})

/** What is out and can I install it now: the newest, its facts, what happens if nothing is done; a row per kind. */
export function ReleaseOut({
    network,
    machines,
    onUpdate,
}: {
    network: NetworkView
    machines: Machine[]
    onUpdate: () => void
}) {
    const out = outRelease(network, machines)
    const info = KINDS.map((k) => network.channels?.[k]?.newest).find((r) => r?.version === out?.version)
    const current = !!out && !out.behind && machines.some((m) => m.release)
    const title = !out ? t.noneOut : current ? t.current(out.version) : t.out(out.version)
    const meta = info && [
        info.released_at && t.onChannel(channelName(network, out?.version), day(info.released_at)),
        info.rollback_safe && info.unattended ? t.rollbackSafe : t.needsYou,
        out?.behind ? t.behind(out.behind) : null,
    ]
    return (
        <section
            className='k-card'
            aria-labelledby='up-out'
        >
            <div className='up-out'>
                <span className={cn('up-out__icon', current && 'up-out__icon--done')}>
                    {current ? <CircleCheck className='k-icon' /> : <CircleArrowUp className='k-icon' />}
                </span>
                <div className='up-out__main'>
                    <h3
                        id='up-out'
                        className='up-out__title'
                    >
                        {title}
                    </h3>
                    {meta && <p className='up-out__meta'>{meta.filter(Boolean).join(' · ')}</p>}
                    <p className='up-out__meta k-muted'>
                        {network.hold_updates ? t.heldAll : current ? t.scheduleNightly : t.schedule}
                    </p>
                </div>
                <Button
                    variant={out?.behind ? 'primary' : 'secondary'}
                    onClick={onUpdate}
                >
                    {t.updateNow}
                </Button>
            </div>
            <RowList>
                {/* Then each cover app the manager follows, on its own channel of dotdash-utils' releases. */}
                {[...KINDS, ...new Set(machines.filter((m) => m.kind === 'app').map(channelOf))].map((kind) => {
                    const c = network.channels?.[kind]
                    const r = c?.newest
                    const Icon = KIND_ICON[kind] ?? KIND_ICON.app ?? Server
                    return (
                        <div
                            key={kind}
                            className='k-row'
                        >
                            <span className='k-row__lead'>
                                <Icon className='k-icon' />
                            </span>
                            <span className='k-row__main'>
                                <span className='k-row__title'>
                                    {t.kindRelease[kind as Kind] ?? kindLabel({kind: 'app', product: kind})}
                                </span>
                                <span className='k-row__meta'>
                                    {r
                                        ? [
                                              r.version,
                                              r.released_at && t.released(day(r.released_at)),
                                              r.rollback_safe ? t.rollbackSafe : t.notRollbackSafe,
                                              r.unattended ? t.unattended : t.needsYou,
                                          ]
                                              .filter(Boolean)
                                              .join(' · ')
                                        : t.noRelease}
                                </span>
                            </span>
                            {c?.state === 'stale' && <StatusText tone='warn'>{t.stale(c.why ?? t.notRead)}</StatusText>}
                            {(!c || c.state === 'unknown') && (
                                <StatusText tone='unknown'>{t.unknown(c?.why ?? t.notRead)}</StatusText>
                            )}
                        </div>
                    )
                })}
            </RowList>
        </section>
    )
}

/** Settings › Advanced: set once, then left alone. */
export function AdvancedSettings() {
    const n = useNetworkForm()
    const {f, set, base, network} = n
    const id = useId()
    const was = (k: Key, text: string) => (n.edited(k) ? t.was(text) : undefined)
    return (
        <SettingsSection
            title={en.settings.advanced}
            line={t.advancedLine}
            applies={
                <>
                    {t.advancedApplies[0]} <b>{t.whenSavedWord}</b>
                    {t.advancedApplies[1]} <b>{t.publishWord}</b>.
                </>
            }
        >
            <NetworkFormBar form={n}>
                <h3 className='st-sub'>{t.theManager}</h3>
                <Card>
                    <div className='k-card__body st-rows'>
                        <FormField
                            row
                            label={t.autoApply}
                            info={t.autoApplyHint}
                            htmlFor={`${id}-auto`}
                            changed={n.edited('auto_apply')}
                            line={was('auto_apply', onOff(base.auto_apply))}
                        >
                            <Switch
                                id={`${id}-auto`}
                                checked={f.auto_apply}
                                onCheckedChange={(auto_apply) => set({auto_apply})}
                            />
                        </FormField>
                        <FormField
                            row
                            label={t.validDays}
                            info={t.validDaysHint}
                            htmlFor={`${id}-days`}
                            changed={n.edited('valid_days')}
                            line={was('valid_days', `${base.valid_days} ${t.days}`)}
                        >
                            <span className='st-num'>
                                <input
                                    id={`${id}-days`}
                                    className='k-input'
                                    type='number'
                                    min={1}
                                    max={365}
                                    required
                                    value={f.valid_days}
                                    onChange={(e) => set({valid_days: Number(e.target.value)})}
                                />
                                <span className='k-unit'>{t.days}</span>
                            </span>
                        </FormField>
                        <FormField
                            row
                            label={t.observeEvery}
                            info={t.observeEveryHint}
                            htmlFor={`${id}-every`}
                            changed={n.edited('observe_every')}
                            line={was('observe_every', `${base.observe_every} ${t.seconds}`)}
                        >
                            <span className='st-num'>
                                <input
                                    id={`${id}-every`}
                                    className='k-input'
                                    type='number'
                                    min={30}
                                    max={3600}
                                    required
                                    value={f.observe_every}
                                    onChange={(e) => set({observe_every: Number(e.target.value)})}
                                />
                                <span className='k-unit'>{t.seconds}</span>
                            </span>
                        </FormField>
                        <FormField
                            row
                            label={t.updateMinutes}
                            info={t.updateMinutesHint}
                            htmlFor={`${id}-updating`}
                            changed={n.edited('update_minutes')}
                            line={was('update_minutes', `${base.update_minutes} ${t.minutes}`)}
                        >
                            <span className='st-num'>
                                <input
                                    id={`${id}-updating`}
                                    className='k-input'
                                    type='number'
                                    min={10}
                                    max={60}
                                    required
                                    value={f.update_minutes}
                                    onChange={(e) => set({update_minutes: Number(e.target.value)})}
                                />
                                <span className='k-unit'>{t.minutes}</span>
                            </span>
                        </FormField>
                    </div>
                </Card>
                <h3 className='st-sub'>{t.everyServer}</h3>
                <Card>
                    <div className='k-card__body st-rows'>
                        <div className='st-block'>
                            <FormField
                                label={t.cdnExtra}
                                info={t.cdnExtraHint}
                                htmlFor={`${id}-cdn`}
                                changed={n.edited('cdn_extra')}
                            >
                                <textarea
                                    id={`${id}-cdn`}
                                    className='st-textarea'
                                    rows={4}
                                    spellCheck={false}
                                    value={f.cdn_extra}
                                    placeholder='{"edge.example.net": {"uplinkHTTPMethod": "GET"}}'
                                    aria-invalid={n.cdnExtra === undefined}
                                    onChange={(e) => set({cdn_extra: e.target.value})}
                                />
                            </FormField>
                        </div>
                    </div>
                </Card>
            </NetworkFormBar>
            <SyncHint />
            <CleanIpKey />
            <IpapiKey />
            <KeyValueList
                className='px-1 pt-3'
                items={[
                    network.target ? {label: t.bucket, value: <Code value={network.target} />} : null,
                    {label: t.revision, value: network.revision},
                ]}
            />
        </SettingsSection>
    )
}
