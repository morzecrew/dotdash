import {Checkbox, Field, InfoTip, Input, Label, Switch} from '@morze/ui'
import {useId, useState, type ReactNode} from 'react'

import type {Schemas} from '@/shared/api/client'
import {cdnDomain} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'

import type {Settings} from './api'

const f = en.forms

type Server = Schemas['ServerSettings']
type Relay = Schemas['RelaySettings']
type Canary = Schemas['CanarySettings']
export type Kind = 'server' | 'relay' | 'canary'

/** A new machine's settings: its kind's defaults, as the service has them; a canary watching what is given. */
export const blank = (kind: Kind, watches?: string): Settings =>
    kind === 'server' ? {kind} : kind === 'relay' ? {kind} : {kind, watches: watches ? [watches] : []}

/**
 * The names a machine's settings can point at: the draft's groups, relays, what a canary may watch and its pools; and
 * the hosts of the CDNs in front of the relay edited, as its facts name them.
 */
export type Choices = {groups: string[]; relays: string[]; watchable: string[]; pools: string[]; fronts: string[]}

/** A tab of the settings dialog. */
export type Part = 'general' | 'links' | 'release' | 'credential'

const LINKS = ['server_link', 'off', 'cdn_names', 'via', 'via_link', 'via_fingerprint']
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
}

/** A machine's settings, by kind, as the service types them: a server's, a relay's or a canary's. */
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

const split = (text: string) => text.split(/[\s,]+/).filter(Boolean)

/** A list of words as one line: what is typed stays as typed, and the list follows it. */
function ListInput({
    label,
    hint,
    value,
    onChange,
}: {
    label: string
    hint: string
    value: string[]
    onChange: (v: string[]) => void
}) {
    const id = useId()
    const [text, setText] = useState(value.join(' '))
    return (
        <Field>
            <Labelled
                id={id}
                label={label}
                hint={hint}
            />
            <Input
                id={id}
                className='font-mono text-xs'
                value={text}
                onChange={(e) => {
                    setText(e.target.value)
                    onChange(split(e.target.value))
                }}
            />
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
}: {
    label: string
    hint: string
    options: string[]
    value: string[]
    onChange: (v: string[]) => void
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
                            onCheckedChange={(on) => onChange(on ? [...value, o] : value.filter((v) => v !== o))}
                        />
                        <Label htmlFor={`${id}-${o}`}>{o}</Label>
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

/** A name for each CDN in front of a relay, by its host; unnamed, its domain, the field's placeholder. */
function CdnNames({
    hosts,
    value,
    onChange,
}: {
    hosts: string[]
    value: Record<string, string>
    onChange: (v: Record<string, string>) => void
}) {
    const id = useId()
    if (!hosts.length) return null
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
                    {f.cdnNames}
                </span>
                <InfoTip
                    size='sm'
                    about={f.cdnNames}
                >
                    {f.cdnNamesHint}
                </InfoTip>
            </span>
            {hosts.map((h, i) => (
                <Field key={h}>
                    <Label
                        htmlFor={`${id}-${i}`}
                        className='font-mono text-xs break-all'
                    >
                        {h}
                    </Label>
                    <Input
                        id={`${id}-${i}`}
                        value={value[h] ?? ''}
                        placeholder={cdnDomain(h)}
                        maxLength={32}
                        onChange={(e) =>
                            onChange(
                                Object.fromEntries(
                                    Object.entries({...value, [h]: e.target.value}).filter(([, n]) => n.trim()),
                                ),
                            )
                        }
                    />
                </Field>
            ))}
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
                    <ListInput
                        label={f.cdnHosts}
                        hint={f.listHint}
                        value={value.cdn_hosts ?? []}
                        onChange={(cdn_hosts) => set({cdn_hosts})}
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

function RelayFields({value, onChange, choices, staged, part}: {value: Relay} & Omit<Props, 'value'>) {
    const set = (change: Partial<Relay>) => onChange({...value, ...change})
    const on = under(part)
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
                    <ListInput
                        label={f.off}
                        hint={f.offHint}
                        value={value.off ?? []}
                        onChange={(off) => set({off})}
                    />
                    <CdnNames
                        hosts={choices.fronts}
                        value={value.cdn_names ?? {}}
                        onChange={(cdn_names) => set({cdn_names})}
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
