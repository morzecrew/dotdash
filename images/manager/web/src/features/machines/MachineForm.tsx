import {Checkbox, Field, InfoTip, Input, Label, Switch} from '@morze/ui'
import {useId, type ReactNode} from 'react'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import type {Machine, Settings} from './api'

const f = en.forms

type Server = Schemas['ServerSettings']
type Relay = Schemas['RelaySettings']
type Canary = Schemas['CanarySettings']
type Utility = Schemas['UtilitySettings'] | Schemas['AppSettings']
export type Kind = 'server' | 'relay' | 'canary' | 'utility'

/** A new machine's settings: its kind's defaults, as the service has them; a canary watching what is given. */
export const blank = (kind: Kind, watches?: string): Settings =>
    kind === 'canary' ? {kind, watches: watches ? [watches] : []} : {kind}

/**
 * A new machine's settings like x's, a server's or relay's: a server's kind, group (`a`, the roster's only one, where
 * it names none) and its own release; a relay's groups, tunnel groups, server link, spare, standby and release. Never
 * its provider or address date, the operator's record per machine; nor what Add takes nowhere (a relay's cdn_only,
 * which its CDNs, not copied, would decide; pools).
 */
export function likeSettings(x: Machine): Settings {
    const s = x.settings
    if (s.kind === 'server') return {kind: 'server', group: s.group ?? x.groups[0] ?? null, release: s.release}
    if (s.kind === 'relay') {
        const {groups, tunnel_group, server_link, spare, standby, release} = s
        return {kind: 'relay', groups, tunnel_group, server_link, spare, standby, release}
    }
    return blank('server')
}

/** The next free name after a machine's: `a1` to `a2`, `edge` to `edge-2`, past any taken. */
export function nextName(name: string, taken: string[]): string {
    const m = /^(.*?)(\d+)$/.exec(name)
    const stem = m ? m[1] : `${name}-`
    let n = m ? Number(m[2]) + 1 : 2
    while (taken.includes(`${stem}${n}`)) n++
    return `${stem}${n}`
}

/**
 * The names a machine's settings can point at: the draft's groups, relays, what a canary may watch and its pools; and
 * the hosts of the CDNs in front of the relay edited, as its facts name them.
 */
export type Choices = {groups: string[]; relays: string[]; watchable: string[]; pools: string[]}

/** A tab of the settings dialog. */
export type Part = 'general' | 'links' | 'release' | 'credential'

const LINKS = ['server_link', 'off', 'cdn_only', 'via', 'via_link', 'via_fingerprint']
/** The tab a setting is under. */
export const partOf = (key: string): Part => (key === 'release' ? 'release' : LINKS.includes(key) ? 'links' : 'general')

/** The tabs with something changed: each setting edited that differs from before, and a credential typed. */
export function changedParts(before: Settings, after: Settings | null, credentials: string): Set<Part> {
    const out = new Set<Part>(credentials ? ['credential'] : [])
    if (!after) return out
    const was = before as Record<string, unknown>
    const now = after as Record<string, unknown>
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)]))
        if (JSON.stringify(was[key] ?? null) !== JSON.stringify(now[key] ?? null)) out.add(partOf(key))
    return out
}

/**
 * staged: the release its channel staged, as its row says, which its release may name. part: one tab's settings
 * alone; all of them without.
 */
type Props = {
    value: Settings
    onChange: (value: Settings) => void
    choices: Choices
    staged?: string | null
    part?: Part
    /** A relay with CDNs in front of it: whether devices reach it through them alone now. Without, no such field. */
    cdnOnly?: boolean
    /** A relay's own entries, as its facts name them ("reality", "mkcp 8447", "hy2 443"); unread, every path. */
    entries?: string[]
}

// Every path a relay's off= names but its CDNs' (core/render.py PATHS), and how devices' links name each.
const OFFABLE = ['reality', 'xhttp', 'mkcp', 'hysteria2'] as const
const linkName = (p: string) => (p === 'hysteria2' ? 'hy2' : p)

/** The paths a relay's form offers to leave out: those it serves (REALITY always), and any already out. */
export function offable(entries: string[] | undefined, off: string[]): string[] {
    if (!entries) return [...OFFABLE]
    const named = entries.map((e) => e.split(' ')[0] ?? '')
    const served = new Set(named.map((n) => (n === 'hy2' ? 'hysteria2' : n)))
    return OFFABLE.filter((p) => p === 'reality' || served.has(p) || off.includes(p))
}

/** A machine's settings, by kind, as the service types them: a server's, a relay's, a canary's or acme-dns's. */
export function MachineForm({value, ...props}: Props) {
    if (value.kind === 'server')
        return (
            <ServerFields
                value={value}
                {...props}
            />
        )
    if (value.kind === 'relay')
        return (
            <RelayFields
                value={value}
                {...props}
            />
        )
    if (value.kind === 'canary')
        return (
            <CanaryFields
                value={value}
                {...props}
            />
        )
    if (value.kind === 'utility' || value.kind === 'app')
        return (
            <UtilityFields
                value={value}
                {...props}
            />
        )
    return null
}

/** A field's label, and its hint behind an ⓘ beside it. */
function Labelled({id, label, hint}: {id: string; label: string; hint?: string}) {
    return (
        <span className='flex items-center gap-1.5'>
            <Label htmlFor={id}>{label}</Label>
            {hint && (
                <InfoTip
                    size='sm'
                    about={label}
                >
                    {hint}
                </InfoTip>
            )}
        </span>
    )
}

/**
 * The release the manager's document names for it: none, its update timer decides; hold, where it is; or a version,
 * the one its channel staged or the one named before, which it installs and then stays on.
 */
function ReleaseField({
    value,
    staged,
    onChange,
}: {
    value: string | null | undefined
    staged?: string | null
    onChange: (v: string | null) => void
}) {
    const id = useId()
    const versions = [...new Set([staged, value].filter((v): v is string => !!v && v !== 'hold'))]
    return (
        <Field>
            <Labelled
                id={id}
                label={f.release}
                hint={f.releaseHint}
            />
            <select
                id={id}
                className='mz-input'
                value={value ?? ''}
                onChange={(e) => onChange(e.target.value || null)}
            >
                <option value=''>{f.releaseTimer}</option>
                <option value='hold'>{f.releaseHold}</option>
                {versions.map((v) => (
                    <option
                        key={v}
                        value={v}
                    >
                        {f.releaseVersion(v)}
                    </option>
                ))}
            </select>
        </Field>
    )
}

/** Native: Radix's Select writes a <style> element, which the service's CSP refuses. */
function Choice<T extends string>({
    label,
    value,
    options,
    onChange,
    empty,
}: {
    label: string
    value: T | null | undefined
    options: readonly T[]
    onChange: (v: T | null) => void
    empty?: string
}) {
    const id = useId()
    return (
        <Field>
            <Label htmlFor={id}>{label}</Label>
            <select
                id={id}
                className='mz-input'
                value={value ?? ''}
                onChange={(e) => onChange((e.target.value || null) as T | null)}
            >
                {empty !== undefined && <option value=''>{empty}</option>}
                {options.map((o) => (
                    <option
                        key={o}
                        value={o}
                    >
                        {o}
                    </option>
                ))}
            </select>
        </Field>
    )
}

/** A switch with its label, and one short line under it. */
function Toggle({
    label,
    hint,
    checked,
    onChange,
}: {
    label: string
    hint?: string
    checked: boolean
    onChange: (v: boolean) => void
}) {
    const id = useId()
    return (
        <div className='flex items-start justify-between gap-4'>
            <div className='flex flex-col'>
                <Label htmlFor={id}>{label}</Label>
                {hint && <span className='text-xs text-(--mz-text-dim)'>{hint}</span>}
            </div>
            <Switch
                id={id}
                checked={checked}
                onCheckedChange={onChange}
            />
        </div>
    )
}

/** Names ticked from a list; none ticked is null where the service reads that as "all". */
function Ticks({
    label,
    hint,
    options,
    value,
    onChange,
    name = (o) => o,
    disabled,
}: {
    label: string
    hint: string
    options: string[]
    value: string[]
    onChange: (v: string[]) => void
    /** How an option reads, where it differs from its value. */
    name?: (o: string) => string
    disabled?: boolean
}) {
    const id = useId()
    if (!options.length) return null
    return (
        <div
            role='group'
            aria-labelledby={`${id}-label`}
            className='flex flex-col gap-2'
        >
            <span className='flex items-center gap-1.5'>
                <span
                    id={`${id}-label`}
                    className='text-sm font-medium'
                >
                    {label}
                </span>
                <InfoTip
                    size='sm'
                    about={label}
                >
                    {hint}
                </InfoTip>
            </span>
            <div className='flex flex-wrap gap-x-4 gap-y-1.5'>
                {options.map((o) => (
                    <span
                        key={o}
                        className='flex items-center gap-2'
                    >
                        <Checkbox
                            id={`${id}-${o}`}
                            checked={value.includes(o)}
                            disabled={disabled}
                            onCheckedChange={(on) => onChange(on ? [...value, o] : value.filter((v) => v !== o))}
                        />
                        <Label htmlFor={`${id}-${o}`}>{name(o)}</Label>
                    </span>
                ))}
            </div>
        </div>
    )
}

type Place = Partial<Pick<Server, 'provider' | 'address_since'>>

function Where({value, onChange}: {value: Place; onChange: (v: Place) => void}) {
    const id = useId()
    return (
        <div className='grid gap-4 sm:grid-cols-2'>
            <Field>
                <Label htmlFor={`${id}-provider`}>{f.provider}</Label>
                <Input
                    id={`${id}-provider`}
                    value={value.provider ?? ''}
                    maxLength={64}
                    onChange={(e) => onChange({provider: e.target.value || null})}
                />
            </Field>
            <Field>
                <Label htmlFor={`${id}-since`}>{f.addressSince}</Label>
                <Input
                    id={`${id}-since`}
                    type='date'
                    value={value.address_since ?? ''}
                    onChange={(e) => onChange({address_since: e.target.value || null})}
                />
            </Field>
        </div>
    )
}

function Fields({children}: {children: ReactNode}) {
    return <div className='flex flex-col gap-4'>{children}</div>
}

/** Whether a field of this tab shows: every field shows where no tab is given. */
const under = (part: Part | undefined) => (p: Part) => !part || part === p

function ServerFields({value, onChange, choices, staged, part}: {value: Server} & Omit<Props, 'value'>) {
    const set = (change: Partial<Server>) => onChange({...value, ...change})
    const on = under(part)
    return (
        <Fields>
            {on('general') && (
                <>
                    <Choice
                        label={f.group}
                        value={value.group}
                        options={choices.groups}
                        empty={f.groupAuto}
                        onChange={(group) => set({group})}
                    />
                    <Where
                        value={value}
                        onChange={set}
                    />
                </>
            )}
            {on('release') && (
                <ReleaseField
                    value={value.release}
                    staged={staged}
                    onChange={(release) => set({release})}
                />
            )}
        </Fields>
    )
}

const SERVER_LINKS = ['xhttp-reality', 'reality'] as const
const VIA_LINKS = ['reality', 'xhttp'] as const
const FINGERPRINTS = ['chrome', 'firefox', 'safari', 'edge', 'ios', 'android', 'random', 'none'] as const
const IPV6 = ['allow', 'block'] as const

/** The groups a relay is standby in: true is every group it serves. */
const standbyIn = (r: Relay, all: string[]) =>
    r.standby === true ? (r.groups ?? all) : Array.isArray(r.standby) ? r.standby : []

function RelayFields({
    value,
    onChange,
    choices,
    staged,
    part,
    cdnOnly,
    entries,
}: {value: Relay} & Omit<Props, 'value'>) {
    const set = (change: Partial<Relay>) => onChange({...value, ...change})
    const on = under(part)
    const off = value.off ?? []
    const own = offable(entries, off)
    const cdnsOnly = cdnOnly !== undefined && (value.cdn_only ?? cdnOnly)
    return (
        <Fields>
            {on('general') && (
                <>
                    <Ticks
                        label={f.groups}
                        hint={f.groupsHint}
                        options={choices.groups}
                        value={value.groups ?? []}
                        onChange={(groups) => set({groups: groups.length ? groups : null})}
                    />
                    <Ticks
                        label={f.tunnelGroup}
                        hint={f.tunnelGroupHint}
                        options={value.groups ?? choices.groups}
                        value={value.tunnel_group ?? []}
                        onChange={(groups) => set({tunnel_group: groups.length ? groups : null})}
                    />
                    <Choice
                        label={f.ipv6}
                        value={value.ipv6}
                        options={IPV6}
                        empty={f.ipv6Network}
                        onChange={(ipv6) => set({ipv6})}
                    />
                    <Toggle
                        label={f.spare}
                        hint={f.spareHint}
                        checked={!!value.spare}
                        onChange={(spare) => set({spare})}
                    />
                    <Ticks
                        label={f.standby}
                        hint={f.standbyHint}
                        options={value.groups ?? choices.groups}
                        value={standbyIn(value, choices.groups)}
                        onChange={(groups) => {
                            const served = value.groups ?? choices.groups
                            set({standby: !groups.length ? false : groups.length === served.length ? true : groups})
                        }}
                    />
                    <Toggle
                        label={f.split}
                        checked={!!value.split}
                        onChange={(split) => set({split})}
                    />
                    <Toggle
                        label={f.syncTunnel}
                        hint={f.syncTunnelHint}
                        checked={!!value.sync_tunnel}
                        onChange={(sync_tunnel) => set({sync_tunnel})}
                    />
                    <Where
                        value={value}
                        onChange={set}
                    />
                </>
            )}
            {on('links') && (
                <>
                    <Choice
                        label={f.serverLink}
                        value={value.server_link ?? 'xhttp-reality'}
                        options={SERVER_LINKS}
                        onChange={(server_link) => set({server_link: server_link ?? undefined})}
                    />
                    {cdnOnly !== undefined && (
                        <Toggle
                            label={f.cdnOnly}
                            hint={f.cdnOnlyHint}
                            checked={cdnsOnly}
                            onChange={(cdn_only) => set({cdn_only})}
                        />
                    )}
                    <Ticks
                        label={f.devicePaths}
                        hint={cdnsOnly ? f.devicePathsCdn : f.devicePathsHint}
                        options={own}
                        name={linkName}
                        value={own.filter((p) => !off.includes(p))}
                        disabled={cdnsOnly}
                        // Off what's unticked; an off= this form doesn't offer stays.
                        onChange={(ticked) =>
                            set({
                                off: [
                                    ...off.filter((p) => !own.includes(p)),
                                    ...own.filter((p) => !ticked.includes(p)),
                                ],
                            })
                        }
                    />
                    <Ticks
                        label={f.via}
                        hint={f.viaHint}
                        options={choices.relays}
                        value={value.via ?? []}
                        onChange={(via) => set({via})}
                    />
                    {!!value.via?.length && (
                        <div className='grid gap-4 sm:grid-cols-2'>
                            <Choice
                                label={f.viaLink}
                                value={value.via_link ?? 'reality'}
                                options={VIA_LINKS}
                                onChange={(via_link) => set({via_link: via_link ?? undefined})}
                            />
                            <Choice
                                label={f.viaFingerprint}
                                value={value.via_fingerprint ?? 'chrome'}
                                options={FINGERPRINTS}
                                onChange={(via_fingerprint) => set({via_fingerprint: via_fingerprint ?? undefined})}
                            />
                        </div>
                    )}
                </>
            )}
            {on('release') && (
                <ReleaseField
                    value={value.release}
                    staged={staged}
                    onChange={(release) => set({release})}
                />
            )}
        </Fields>
    )
}

/** acme-dns's: its release alone. */
function UtilityFields({value, onChange, staged, part}: {value: Utility} & Omit<Props, 'value'>) {
    return (
        <Fields>
            {under(part)('release') && (
                <ReleaseField
                    value={value.release}
                    staged={staged}
                    onChange={(release) => onChange({...value, release})}
                />
            )}
        </Fields>
    )
}

function CanaryFields({value, onChange, choices, staged, part}: {value: Canary} & Omit<Props, 'value'>) {
    const on = under(part)
    return (
        <Fields>
            {on('general') && (
                <>
                    <Ticks
                        label={f.watches}
                        hint={f.watchesHint}
                        options={choices.watchable}
                        value={value.watches ?? []}
                        onChange={(watches) => onChange({...value, watches})}
                    />
                    <Ticks
                        label={f.pools}
                        hint={f.poolsHint}
                        options={choices.pools}
                        value={value.pools ?? []}
                        onChange={(pools) => onChange({...value, pools})}
                    />
                </>
            )}
            {on('release') && (
                <ReleaseField
                    value={value.release}
                    staged={staged}
                    onChange={(release) => onChange({...value, release})}
                />
            )}
        </Fields>
    )
}
