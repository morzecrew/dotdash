import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {CircleArrowUp, Ellipsis, Lock} from 'lucide-react'
import {Fragment, useId, useState, type ReactNode} from 'react'

import {useRollout} from '@/features/apply/Waves'
import {notifyError} from '@/features/auth/StepUp'
import {CleanIpKey, IpapiKey} from '@/features/cleanip/CleanIpKey'
import {channelOf, machinesQuery, shownName, type Machine} from '@/features/machines/api'
import {and} from '@/features/machines/MachinePage'
import {HOURS, KIND_ICON} from '@/features/overview/overview'
import {SaveBar, SettingsSection} from '@/features/settings/Section'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {CDN_THROUGH, SLOW_MS} from '@/shared/slow'
import {Button} from '@/shared/ui/Button'
import {Card, RowButton, RowList} from '@/shared/ui/Card'
import {Code} from '@/shared/ui/Code'
import {DialogFrame} from '@/shared/ui/Dialog'
import {FormField} from '@/shared/ui/FormField'
import {KeyValueList} from '@/shared/ui/KeyValueList'
import {MenuContent, MenuItem} from '@/shared/ui/Menu'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'
import {StatusText} from '@/shared/ui/StatusText'
import {Switch} from '@/shared/ui/Switch'
import {toast} from '@/shared/ui/Toast'

import {asEdit, draftChanged, networkQuery, saveNetwork, type NetworkEdit, type NetworkView} from './api'
import {HeldRow, HoldDialog, NextRows, UpToDateRow} from './Next'
import {DOTDASH, footOf, lineMeta, lineOf, newest, nextOf, UTILS, type UpdateLine, type Way} from './updates'
import {SyncHint} from './SyncHint'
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
    once: n.once,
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

/** Settings › Updates: what happens next on each line, then the lines, each opening who moves it. */
export function UpdatesSettings() {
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
            <NextCard />
            <LinesCard />
        </SettingsSection>
    )
}

/**
 * Next: tonight in time order, then what waits for you; the lines with nothing to do in its foot. Update now is its
 * main button while some line is behind, else in its menu, for going back to an older release, with Hold every update.
 */
function NextCard() {
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const next = nextOf(network, machines, useRollout())
    const [updating, setUpdating] = useState(false)
    const [holding, setHolding] = useState(false)
    const primary = next.behind.length > 0 && !next.held
    return (
        <Card
            title={t.next.title}
            meta={t.next.meta}
            actions={
                <>
                    {primary && (
                        <Button
                            variant='primary'
                            size='sm'
                            onClick={() => setUpdating(true)}
                        >
                            {t.updateNow}
                        </Button>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant='ghost'
                                size='sm'
                                icon
                                aria-label={t.next.menu}
                            >
                                <Ellipsis className='k-icon k-icon--sm' />
                            </Button>
                        </DropdownMenuTrigger>
                        <MenuContent>
                            {!primary && (
                                <MenuItem
                                    icon={CircleArrowUp}
                                    onSelect={() => setUpdating(true)}
                                >
                                    {t.updateNow}
                                </MenuItem>
                            )}
                            {!next.held && (
                                <MenuItem
                                    icon={Lock}
                                    onSelect={() => setHolding(true)}
                                >
                                    {t.hold.menu}
                                </MenuItem>
                            )}
                        </MenuContent>
                    </DropdownMenu>
                </>
            }
            foot={footOf(next)}
        >
            {next.held ? <HeldRow next={next} /> : next.rows.length ? <NextRows rows={next.rows} /> : <UpToDateRow />}
            <UpdateDialog
                open={updating}
                onOpenChange={setUpdating}
                kind={next.rows[0]?.line}
            />
            <HoldDialog
                open={holding}
                onOpenChange={setHolding}
                hold
            />
        </Card>
    )
}

const day = (at: number) => new Date(at * 1000).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})

/** The channels lines read: a cover app's, each product the manager follows. */
const channelsOf = (machines: Machine[], lines: readonly UpdateLine[]) =>
    lines.flatMap((line) =>
        line === 'app' ? [...new Set(machines.filter((m) => m.kind === 'app').map(channelOf))] : [line],
    )

/** The release lines follow, said once over them, with when it came out: Next says what of it needs you. */
function ReleaseHead({product, lines}: {product: string; lines: readonly UpdateLine[]}) {
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const version = newest(network, machines, lines)
    const channels = channelsOf(machines, lines).map((k) => [k, network.channels?.[k]] as const)
    const at = channels.map(([, c]) => c?.newest).find((r) => r?.version === version)?.released_at
    const stale = channels.find(([, c]) => c?.state === 'stale')?.[1]
    const unread = channels.find(([, c]) => !c || c.state === 'unknown')
    return (
        <div className='up-sub'>
            <b>{version ? `${product} ${version}` : product}</b>
            {version ? at && t.lines.outSince(day(at)) : t.lines.noRelease}
            {stale ? (
                <StatusText tone='warn'>{t.stale(stale.why ?? t.notRead)}</StatusText>
            ) : unread ? (
                <StatusText tone='unknown'>{t.unknown(unread[1]?.why ?? t.notRead)}</StatusText>
            ) : null}
        </div>
    )
}

/** Lines, grouped by the release they follow: each reads who moves it and what runs, and opens to change who. */
function LinesCard() {
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const [open, setOpen] = useState<UpdateLine | null>(null)
    const groups = (
        [
            ['dotdash', DOTDASH],
            ['dotdash-utils', UTILS],
        ] as const
    )
        .map(([product, lines]) => [product, lines.filter((l) => machines.some((m) => m.kind === l))] as const)
        .filter(([, lines]) => lines.length > 0)
    if (!groups.length) return null
    return (
        <Card
            title={t.lines.title}
            meta={t.lines.meta}
        >
            {groups.map(([product, lines]) => (
                <Fragment key={product}>
                    <ReleaseHead
                        product={product}
                        lines={lines}
                    />
                    <RowList>
                        {lines.map((line) => (
                            <RowButton
                                key={line}
                                icon={KIND_ICON[line]}
                                title={t.kindRelease[line]}
                                meta={lineMeta(network, machines, line)}
                                onClick={() => setOpen(line)}
                            />
                        ))}
                    </RowList>
                </Fragment>
            ))}
            {open && (
                <LineDialog
                    line={open}
                    onClose={() => setOpen(null)}
                />
            )}
        </Card>
    )
}

/** Who moves a line, each way said for this line now; into the draft, out with the next Publish. */
function LineDialog({line, onClose}: {line: UpdateLine; onClose: () => void}) {
    const id = useId()
    const l = t.line
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    const {follow, own, way, named} = lineOf(network, machines, line)
    const [pick, setPick] = useState<Way>(way)
    const hour = HOURS[line]
    const runs = [...new Set(follow.map((m) => m.release).filter(Boolean))].join(', ')
    const choices: [Way, string, string][] = [
        ...(way === 'pin' && named ? [['pin', t.pinned(named), l.pin(named)] as [Way, string, string]] : []),
        ['nightly', way === 'pin' ? t.backToNightly : t.nightly, l.nightly(t.lineNoun[line], line === 'utility', hour)],
        [
            'through',
            t.through,
            network.auto_apply ? l.throughOn(hour, line === 'server' || line === 'relay') : l.throughOff,
        ],
        ['stay', t.stay, l.stay(runs)],
    ]
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => {
            const through = (network.through ?? []).filter((k) => k !== line)
            return saveNetwork({
                ...asEdit(network),
                through: pick === 'through' ? [...through, line] : through,
                once: (network.once ?? []).filter((k) => k !== line),
                [`${line}_release`]: pick === 'stay' ? 'hold' : pick === 'through' ? named : null,
            })
        },
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: en.machine.saved, tone: 'success'})
            onClose()
        },
        onError: notifyError,
    })
    const who = follow.length > 3 ? t.next.many(follow.length, t.lineWord[line]) : and(follow.map(shownName))
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={t.kindRelease[line]}
            description={
                <>
                    {l.who(who ?? l.itsMachines)}
                    {own.length > 0 && (
                        <>
                            {' '}
                            {own.map((m, i) => (
                                <Fragment key={m.name}>
                                    {i > 0 && (i === own.length - 1 ? ' and ' : ', ')}
                                    <Link
                                        to='/machines/$name'
                                        params={{name: m.name}}
                                        className='k-link'
                                    >
                                        {shownName(m)}
                                    </Link>
                                </Fragment>
                            ))}
                            {l.own(own.length === 1)}
                        </>
                    )}
                </>
            }
            footer={
                <>
                    <span className='k-dialog__note'>{l.note}</span>
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        variant='primary'
                        disabled={pick === way}
                        loading={save.isPending}
                        onClick={() => save.mutate()}
                    >
                        {l.save}
                    </Button>
                </>
            }
        >
            <div
                role='radiogroup'
                aria-label={t.kindRelease[line]}
            >
                {choices.map(([value, label, meta]) => (
                    <label
                        key={value}
                        className='sp-choice'
                    >
                        <input
                            type='radio'
                            name={`${id}-way`}
                            className='k-check'
                            checked={pick === value}
                            onChange={() => setPick(value)}
                        />
                        <span className='sp-choice__main'>
                            <span>{label}</span>
                            <span className='sp-choice__meta'>{meta}</span>
                        </span>
                    </label>
                ))}
            </div>
        </DialogFrame>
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
