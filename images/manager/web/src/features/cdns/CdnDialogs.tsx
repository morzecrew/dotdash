import {cn} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {useNavigate} from '@tanstack/react-router'
import {ChevronDown, ChevronRight, Lock, Plus, ShieldAlert, TriangleAlert, X} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {CheckChoice, CheckList, RadioList} from '@/features/devices/Choices'
import {machinesQuery} from '@/features/machines/api'
import {machinesChanged} from '@/features/machines/MachineEdit'
import {networkQuery} from '@/features/network/api'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {CDN_THROUGH} from '@/shared/slow'
import {Button} from '@/shared/ui/Button'
import {Code} from '@/shared/ui/Code'
import {DialogFrame} from '@/shared/ui/Dialog'
import {Skeleton} from '@/shared/ui/EmptyState'
import {FormError} from '@/shared/ui/FormError'
import {Picker} from '@/shared/ui/Picker'
import {Hint, Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {addCdn, cdnChecklist, editCdn, moveCdn, type Cdn, type CdnEdit, type HostIn, type Unclaimed} from './api'
import {cdnLabel, edgesText, NAME, origins, parseEdges, parseExtra} from './model'

const t = en.cdns
const l = t.list
type Kind = 'site' | 'door'

/** Where the Add dialog starts: from the page, nothing picked; from a kind's button, that kind; from a host, all three. */
export type AddStart = {kind?: Kind; of?: string; host?: string}

// --- Hosts -------------------------------------------------------------------------------------------------------

/** A host as the dialogs edit it: a door's gateway path typed (write-only, so kept unless typed or dropped). */
type HostRow = {key: number; host: string; path: string; extra: string; open: boolean; had?: boolean; drop?: boolean}

let next = 0
const blank = (host = ''): HostRow => ({key: next++, host, path: '', extra: '', open: false})
const HOST = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/

/** Whether the hosts typed will do: each a host name, none twice, each extra empty or a JSON object. */
export function hostsOk(rows: HostRow[]): boolean {
    const named = rows.map((r) => r.host.trim().toLowerCase()).filter(Boolean)
    return (
        named.every((h) => HOST.test(h)) &&
        new Set(named).size === named.length &&
        rows.every((r) => parseExtra(r.extra) !== undefined)
    )
}

/** The hosts as the service takes them: a path only where typed, or null where dropped; else the host keeps its own. */
export const hostsBody = (rows: HostRow[], door: boolean): HostIn[] =>
    rows
        .filter((r) => r.host.trim())
        .map((r) => ({
            host: r.host.trim(),
            extra: parseExtra(r.extra) ?? null,
            ...(door && r.path.trim() ? {path: r.path.trim()} : door && r.drop ? {path: null} : {}),
        }))

function HostsField({rows, onChange, door}: {rows: HostRow[]; onChange: (rows: HostRow[]) => void; door: boolean}) {
    const id = useId()
    const set = (key: number, change: Partial<HostRow>) =>
        onChange(rows.map((r) => (r.key === key ? {...r, ...change} : r)))
    return (
        <div
            className='k-field'
            role='group'
            aria-labelledby={`${id}-label`}
        >
            <span
                id={`${id}-label`}
                className='k-label'
            >
                <Tip content={t.hostsTip}>{t.hosts}</Tip>
            </span>
            <div className='cd-hosts'>
                {rows.map((r, i) => {
                    const extraOk = parseExtra(r.extra) !== undefined
                    return (
                        <div
                            key={r.key}
                            className='cd-host'
                        >
                            <div className='cd-host__line'>
                                <input
                                    className='k-input font-mono text-[13px]'
                                    aria-label={t.host(i + 1)}
                                    placeholder='q0.edge.example.net'
                                    value={r.host}
                                    spellCheck={false}
                                    autoComplete='off'
                                    onChange={(e) => set(r.key, {host: e.target.value})}
                                />
                                {rows.length > 1 && (
                                    <Button
                                        variant='ghost'
                                        icon
                                        aria-label={t.removeHost(r.host)}
                                        onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
                                    >
                                        <X className='k-icon k-icon--sm' />
                                    </Button>
                                )}
                            </div>
                            <button
                                type='button'
                                className='k-btn k-btn--link cd-host__more'
                                aria-expanded={r.open}
                                onClick={() => set(r.key, {open: !r.open})}
                            >
                                {r.open ? (
                                    <ChevronDown className='k-icon k-icon--sm' />
                                ) : (
                                    <ChevronRight className='k-icon k-icon--sm' />
                                )}
                                {door ? t.more : t.moreSite}
                            </button>
                            {r.open && (
                                <div className='cd-host__open'>
                                    {door && (
                                        <div className='k-field'>
                                            <label
                                                className='k-label'
                                                htmlFor={`${id}-${r.key}-path`}
                                            >
                                                {t.path}
                                            </label>
                                            <input
                                                id={`${id}-${r.key}-path`}
                                                className='k-input font-mono text-[13px]'
                                                type='password'
                                                autoComplete='off'
                                                placeholder={r.had && !r.drop ? '••••••••' : 'e/k3y/s'}
                                                value={r.path}
                                                onChange={(e) => set(r.key, {path: e.target.value, drop: false})}
                                            />
                                            <span className='k-hint'>
                                                {r.had && !r.path ? (
                                                    r.drop ? (
                                                        t.pathDropped
                                                    ) : (
                                                        <>
                                                            {t.pathKept}{' '}
                                                            <button
                                                                type='button'
                                                                className='k-btn k-btn--link'
                                                                onClick={() => set(r.key, {drop: true})}
                                                            >
                                                                {t.pathDrop}
                                                            </button>
                                                        </>
                                                    )
                                                ) : (
                                                    t.pathHint
                                                )}
                                            </span>
                                        </div>
                                    )}
                                    <div className={cn('k-field', !extraOk && 'is-invalid')}>
                                        {door && (
                                            <label
                                                className='k-label'
                                                htmlFor={`${id}-${r.key}-extra`}
                                            >
                                                {t.extra}
                                            </label>
                                        )}
                                        <textarea
                                            id={`${id}-${r.key}-extra`}
                                            aria-label={door ? undefined : t.extra}
                                            className='st-textarea font-mono text-[13px]'
                                            rows={3}
                                            spellCheck={false}
                                            placeholder='{"xPaddingBytes": "100-1000"}'
                                            value={r.extra}
                                            aria-invalid={!extraOk}
                                            onChange={(e) => set(r.key, {extra: e.target.value})}
                                        />
                                        <span className={extraOk ? 'k-hint' : 'k-error'}>
                                            {extraOk ? t.extraHint : t.extraInvalid}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
                <button
                    type='button'
                    className='k-btn k-btn--link cd-host__add'
                    onClick={() => onChange([...rows, blank()])}
                >
                    <Plus className='k-icon k-icon--sm' />
                    {t.addHost}
                </button>
            </div>
            {door && <span className='k-hint'>{t.hostsDoor}</span>}
        </div>
    )
}

// --- Name ----------------------------------------------------------------------------------------------------------

function NameField({value, onChange}: {value: string; onChange: (v: string) => void}) {
    const id = useId()
    const bad = !!value.trim() && !NAME.test(value.trim())
    return (
        <div className={cn('k-field', bad && 'is-invalid')}>
            <label
                className='k-label'
                htmlFor={id}
            >
                {t.name}
            </label>
            <input
                id={id}
                className='k-input'
                value={value}
                maxLength={32}
                spellCheck={false}
                autoComplete='off'
                placeholder='edge-a'
                aria-invalid={bad}
                aria-describedby={`${id}-warn`}
                onChange={(e) => onChange(e.target.value)}
            />
            <span className={bad ? 'k-error' : 'k-hint'}>{t.nameRules}</span>
            <p
                id={`${id}-warn`}
                className='k-callout cd-warn'
            >
                <ShieldAlert className='k-icon' />
                <span>{t.nameWarn}</span>
            </p>
        </div>
    )
}

// --- Edge addresses ------------------------------------------------------------------------------------------------

/**
 * A door's edge addresses, one per line or `any`; empty leaves the relay's own. managed: its relay takes them (0.28
 * and later), said in a note; false, an older relay, the field is disabled and its tooltip says why; unknown, neither.
 */
function EdgesField({
    value,
    onChange,
    of,
    managed,
}: {
    value: string
    onChange: (v: string) => void
    of: string
    managed?: boolean
}) {
    const id = useId()
    const {bad} = parseEdges(value)
    const off = managed === false
    const field = (
        <textarea
            id={id}
            className='st-textarea font-mono text-[13px]'
            rows={3}
            spellCheck={false}
            autoComplete='off'
            placeholder={'198.51.100.0/24\n203.0.113.7'}
            value={value}
            disabled={off}
            aria-invalid={!!bad}
            onChange={(e) => onChange(e.target.value)}
        />
    )
    return (
        <div className={cn('k-field', bad && 'is-invalid')}>
            <label
                className='k-label'
                htmlFor={id}
            >
                <Tip content={t.edgesTip}>{t.edges}</Tip>
            </label>
            {off ? (
                <Hint content={t.edgesOld(of)}>
                    <span
                        tabIndex={0}
                        className='block'
                    >
                        {field}
                    </span>
                </Hint>
            ) : (
                field
            )}
            <span className={bad ? 'k-error' : 'k-hint'}>{bad ? t.edgesInvalid(bad) : t.edgesHint}</span>
            {managed && <span className='k-hint'>{t.edgesNote(of)}</span>}
        </div>
    )
}

// --- Add -----------------------------------------------------------------------------------------------------------

/**
 * Add a CDN: what it is (its kind, with no default from the page; what it is in front of; a name; its hosts), into the
 * draft, then in place of those fields its setup checklist from its machine's facts.
 */
export function AddCdnDialog({
    start,
    unclaimed,
    onClose,
}: {
    start: AddStart
    unclaimed: Unclaimed[]
    onClose: () => void
}) {
    const machines = useQuery(machinesQuery).data ?? []
    const [kind, setKind] = useState<Kind | ''>(start.kind ?? '')
    const [of, setOf] = useState(start.of ?? '')
    const [name, setName] = useState('')
    const [rows, setRows] = useState<HostRow[]>(() => [blank(start.host)])
    const [also, setAlso] = useState<string[]>([])
    const [edgeText, setEdgeText] = useState('')
    const [made, setMade] = useState<Cdn | null>(null)
    const queryClient = useQueryClient()
    const navigate = useNavigate()
    const choices = kind ? origins(machines, kind) : []
    const picked = choices.find((o) => o.name === of && !o.why)
    const spare = unclaimed.filter((u) => u.of === of && u.kind === kind && u.host !== start.host)
    const okHosts = hostsOk(rows)
    const door = kind === 'door'
    const hosts = [...hostsBody(rows, door), ...also.map((host) => ({host}))]
    const edges = parseEdges(edgeText)
    const ready =
        !!kind &&
        !!picked &&
        okHosts &&
        (!name.trim() || NAME.test(name.trim())) &&
        (door ? !edges.bad : hosts.length > 0)
    const add = useMutation({
        mutationFn: () =>
            addCdn({
                kind: kind as Kind,
                of,
                name: name.trim() || undefined,
                hosts,
                ...(door && edges.edges && {edges: edges.edges}),
            }),
        onSuccess: async (cdn) => {
            await machinesChanged(queryClient)
            toast({title: t.added(cdnLabel(cdn)), tone: 'success'})
            setMade(cdn)
        },
    })
    if (made)
        return (
            <DialogFrame
                open
                onOpenChange={(o) => !o && onClose()}
                size='lg'
                title={`${t.add} · ${cdnLabel(made)}`}
                description={`${t.kinds[made.kind]} · ${t.page.inFront} ${made.of}`}
                note={t.toDraft(cdnLabel(made), made.of)}
                footer={
                    <>
                        <Button
                            variant='ghost'
                            onClick={() => {
                                onClose()
                                void navigate({to: '/cdns/$id', params: {id: made.id}})
                            }}
                        >
                            {t.openPage}
                        </Button>
                        <Button
                            variant='primary'
                            onClick={onClose}
                        >
                            {t.done}
                        </Button>
                    </>
                }
            >
                <ChecklistBody cdn={made} />
            </DialogFrame>
        )
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            size='lg'
            title={t.add}
            description={t.addDescription}
            onSubmit={(e) => {
                e.preventDefault()
                if (ready) add.mutate()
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
                        disabled={!ready}
                        loading={add.isPending}
                    >
                        {t.next}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <div className='k-field'>
                    <span className='k-label'>{t.kind}</span>
                    <RadioList
                        label={t.kind}
                        value={kind}
                        onChange={(k) => {
                            setKind(k as Kind)
                            if (k === 'door' && !origins(machines, 'door').some((o) => o.name === of)) setOf('')
                        }}
                        options={(['site', 'door'] as const).map((k) => ({
                            value: k,
                            label: t.kinds[k],
                            hint: t.kindLines[k],
                        }))}
                    />
                </div>
                <div className='k-field'>
                    <span className='k-label'>{t.of}</span>
                    <Picker
                        aria-label={t.of}
                        className='cd-picker'
                        value={of}
                        placeholder={door ? t.ofPickRelay : t.ofPick}
                        onChange={setOf}
                        options={choices.map((o) => ({value: o.name, disabled: !!o.why, hint: o.why}))}
                    />
                </div>
                <NameField
                    value={name}
                    onChange={setName}
                />
                <HostsField
                    rows={rows}
                    onChange={setRows}
                    door={door}
                />
                {door && (
                    <EdgesField
                        value={edgeText}
                        onChange={setEdgeText}
                        of={of}
                    />
                )}
                {spare.length > 0 && (
                    <div className='k-field'>
                        <span className='k-label'>{t.alsoReported(of)}</span>
                        <CheckList label={t.alsoReported(of)}>
                            {spare.map((u) => (
                                <CheckChoice
                                    key={u.host}
                                    label={<span className='k-mono'>{u.host}</span>}
                                    checked={also.includes(u.host)}
                                    onChange={(on) =>
                                        setAlso(on ? [...also, u.host] : also.filter((h) => h !== u.host))
                                    }
                                />
                            ))}
                        </CheckList>
                    </div>
                )}
                <FormError error={add.error} />
            </div>
        </DialogFrame>
    )
}

// --- Checklist -----------------------------------------------------------------------------------------------------

function Step({n, title, children}: {n: number; title: ReactNode; children?: ReactNode}) {
    return (
        <li className='cd-step'>
            <span
                className='cd-step__n'
                aria-hidden
            >
                {n}
            </span>
            <div className='cd-step__main'>
                <span className='cd-step__title'>{title}</span>
                {children}
            </div>
        </li>
    )
}

/**
 * A CDN's setup, from its machine's facts: at the CDN (origin, Host, XHTTP settings for a door), on a relay what its
 * morzer needs, then Publish and the check. Fetched after a step-up and kept in no cache: it carries the CDN path.
 */
export function ChecklistBody({cdn}: {cdn: Cdn}) {
    const stepUp = useStepUp()
    const machines = useQuery(machinesQuery).data ?? []
    const q = useQuery({
        queryKey: ['cdn-checklist', cdn.id],
        queryFn: () => stepUp(() => cdnChecklist(cdn.id)),
        gcTime: 0,
        staleTime: Infinity,
        retry: false,
        refetchOnWindowFocus: false,
    })
    if (q.isPending)
        return (
            <div className='flex flex-col gap-3'>
                <Skeleton className='h-5 w-3/4' />
                <Skeleton className='h-5 w-1/2' />
                <Skeleton className='h-5 w-2/3' />
            </div>
        )
    if (q.error?.name === 'StepUpCancelled')
        return (
            <div className='k-locked'>
                {l.locked}
                <Button onClick={() => void q.refetch()}>
                    <Lock className='k-icon' />
                    {l.show}
                </Button>
            </div>
        )
    if (q.isError) return <p className='k-status--bad'>{errorText(q.error)}</p>
    const c = q.data
    const door = cdn.kind === 'door'
    const relay = cdn.of_kind === 'relay'
    // A relay of 0.28 and later takes its SNI names and its door's edge addresses from the manager: nothing to run.
    const managed = relay && !!cdn.managed
    const hosts = cdn.hosts.map((h) => h.host)
    const missing = relay && !door && !managed ? hosts.filter((h) => c.sni?.[h] === false) : []
    // A relay's cdn_hosts replaces the list whole: every site host it carries, this CDN's with them.
    const node = machines.find((m) => m.name === cdn.of)?.relay
    const sni = [...new Set([...(node?.cdns ?? []).filter((x) => x.kind === 'site').flatMap((x) => x.hosts), ...hosts])]
    const doorHosts = cdn.hosts.map((h) => (h.path ? `${h.host}/<its path>` : h.host)).join(',')
    const port = c.door_port ?? 8880
    let n = 0
    return (
        <div className='cd-list'>
            <h3 className='k-form-section__title'>{l.atCdn}</h3>
            <ol>
                <Step
                    n={++n}
                    title={door ? l.originDoor : l.origin}
                >
                    {c.origin ? (
                        <Code
                            block
                            value={c.origin}
                        />
                    ) : (
                        <span className='k-muted'>{l.originUnknown(cdn.of)}</span>
                    )}
                </Step>
                {!door && (
                    <Step
                        n={++n}
                        title={l.hostHeader}
                    >
                        <span className='k-dim'>
                            <Tip content={l.hostHeaderTip}>{l.hostHeaderLine(c.domain ?? cdn.of)}</Tip>
                        </span>
                    </Step>
                )}
                <Step
                    n={++n}
                    title={l.caching}
                />
                {door && (
                    <Step
                        n={++n}
                        title={l.xhttp}
                    >
                        {c.xhttp_settings ? (
                            <Code
                                block
                                value={c.xhttp_settings}
                            />
                        ) : (
                            <span className='k-muted'>{l.xhttpUnknown(cdn.of)}</span>
                        )}
                    </Step>
                )}
                <Step
                    n={++n}
                    title={l.names}
                >
                    <span className={hosts.length ? 'k-mono k-dim' : 'k-muted'}>
                        {hosts.length ? hosts.join(', ') : l.namesLater}
                    </span>
                </Step>
            </ol>
            <h3 className='k-form-section__title'>{l.onMachine(cdn.of)}</h3>
            <ol start={n + 1}>
                {!relay && (
                    <Step
                        n={++n}
                        title={<span className='k-dim'>{l.server(cdn.of)}</span>}
                    />
                )}
                {missing.map((h) => (
                    <Step
                        key={h}
                        n={++n}
                        title={
                            <span className='k-status--warn'>
                                <TriangleAlert className='k-icon k-icon--sm mr-1 inline' />
                                {l.sniMissing(h, cdn.of)}
                            </span>
                        }
                    >
                        <Code
                            block
                            value={`sudo morzer config set cdn_hosts=${sni.join(',')} && sudo morzer apply`}
                        />
                    </Step>
                ))}
                {relay && !door && !missing.length && (
                    <Step
                        n={++n}
                        title={<span className='k-dim'>{managed ? l.sniManaged(cdn.of) : l.sniOk(cdn.of)}</span>}
                    />
                )}
                {door &&
                    (c.door ? (
                        <Step
                            n={++n}
                            title={l.doorOn(
                                port,
                                c.door_from === 'any' || !c.door_from
                                    ? l.anyAddress
                                    : c.door_from.join(', ') || t.page.noOne,
                            )}
                        />
                    ) : (
                        <Step
                            n={++n}
                            title={managed ? l.doorProfilesManaged : l.doorProfiles}
                        >
                            <Code
                                block
                                value='sudo morzer config get installation.profile'
                            />
                            <Code
                                block
                                value={`sudo morzer config set installation.profile=<its profiles>,http-origin${managed ? '' : ' http_origin_from=<edge addresses|any>'} && sudo morzer apply`}
                            />
                            <span className='k-muted'>{l.doorPort(port)}</span>
                        </Step>
                    ))}
                {door && managed && (
                    <Step
                        n={++n}
                        title={
                            cdn.edges ? (
                                <span className='k-dim'>{l.edgesSet(cdn.of)}</span>
                            ) : (
                                <span className='k-status--warn'>
                                    <TriangleAlert className='k-icon k-icon--sm mr-1 inline' />
                                    {l.edgesMissing(cdn.of)}
                                </span>
                            )
                        }
                    />
                )}
                {door && (
                    <Step
                        n={++n}
                        title={l.doorHosts}
                    >
                        <Code
                            block
                            value={`sudo morzer config set http_origin_host=${doorHosts || '<its names>'} && sudo morzer apply`}
                        />
                        <span className='k-callout cd-warn'>
                            <TriangleAlert className='k-icon' />
                            <span>{managed ? l.doorStaleManaged : l.doorStale}</span>
                        </span>
                    </Step>
                )}
            </ol>
            <h3 className='k-form-section__title'>{l.then}</h3>
            <ol start={n + 1}>
                <Step
                    n={++n}
                    title={l.publish}
                />
                <Step
                    n={++n}
                    title={l.check}
                >
                    <Code
                        block
                        value={c.cdn_check ?? 'sudo morzer task run cdn-check --output'}
                    />
                </Step>
            </ol>
        </div>
    )
}

/** The checklist on its own, from a CDN's page: its Setup card, and after a move. */
export function ChecklistDialog({cdn, onClose}: {cdn: Cdn; onClose: () => void}) {
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            size='lg'
            title={l.title(cdnLabel(cdn))}
            description={`${t.kinds[cdn.kind]} · ${t.page.inFront} ${cdn.of}`}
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
            <ChecklistBody cdn={cdn} />
        </DialogFrame>
    )
}

// --- Settings ------------------------------------------------------------------------------------------------------

/**
 * A CDN's name, hosts (each one's path and extra) and its own line, behind Save. Its kind and machine aren't here:
 * a move covers its machine, and a kind is delete and add, as the CDN's own setup differs.
 */
export function CdnSettingsDialog({cdn, onClose}: {cdn: Cdn; onClose: () => void}) {
    const id = useId()
    const fallback = useQuery(networkQuery).data?.cdn_through ?? CDN_THROUGH
    const [name, setName] = useState(cdn.name ?? '')
    const [rows, setRows] = useState<HostRow[]>(() =>
        cdn.hosts.length
            ? cdn.hosts.map((h) => ({
                  ...blank(h.host),
                  had: h.path,
                  extra: h.extra ? JSON.stringify(h.extra, null, 2) : '',
              }))
            : [blank()],
    )
    const [line, setLine] = useState(cdn.own_line != null ? String(cdn.own_line) : '')
    const [edgeText, setEdgeText] = useState(edgesText(cdn.edges))
    const queryClient = useQueryClient()
    const door = cdn.kind === 'door'
    const lineOk = line === '' || (Number.isInteger(Number(line)) && Number(line) >= 1 && Number(line) <= 100)
    const okHosts = hostsOk(rows)
    const before = JSON.stringify(cdn.hosts.map((h) => ({host: h.host, extra: h.extra ?? null})))
    const hosts = hostsBody(rows, door)
    const edges = parseEdges(edgeText)
    const body: CdnEdit = {
        ...((name.trim() || null) !== (cdn.name ?? null) && {name: name.trim() || null}),
        ...(JSON.stringify(hosts) !== before && {hosts}),
        ...(door && JSON.stringify(edges.edges) !== JSON.stringify(cdn.edges ?? null) && {edges: edges.edges}),
        ...((line === '' ? null : Number(line)) !== (cdn.own_line ?? null) && {
            line: line === '' ? null : Number(line),
        }),
    }
    const changed = Object.keys(body).length > 0
    const ready =
        changed &&
        lineOk &&
        okHosts &&
        !edges.bad &&
        (!name.trim() || NAME.test(name.trim())) &&
        (door || hosts.length > 0)
    const save = useMutation({
        mutationFn: () => editCdn(cdn.id, body),
        onSuccess: async () => {
            await machinesChanged(queryClient)
            toast({title: t.saved, tone: 'success'})
            onClose()
        },
    })
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            size='lg'
            title={t.settingsTitle(cdnLabel(cdn))}
            description={`${t.kinds[cdn.kind]} · ${t.page.inFront} ${cdn.of}`}
            note={t.settingsNote}
            onSubmit={(e) => {
                e.preventDefault()
                if (ready) save.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        disabled={!ready}
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                <NameField
                    value={name}
                    onChange={setName}
                />
                <HostsField
                    rows={rows}
                    onChange={setRows}
                    door={door}
                />
                {door && (
                    <EdgesField
                        value={edgeText}
                        onChange={setEdgeText}
                        of={cdn.of}
                        managed={!!cdn.managed}
                    />
                )}
                <div className={cn('k-field', !lineOk && 'is-invalid')}>
                    <label
                        className='k-label'
                        htmlFor={`${id}-line`}
                    >
                        {t.line}
                    </label>
                    <span className='st-num'>
                        <input
                            id={`${id}-line`}
                            className='k-input'
                            type='number'
                            min={1}
                            max={100}
                            step={1}
                            placeholder={String(fallback)}
                            value={line}
                            aria-invalid={!lineOk}
                            onChange={(e) => setLine(e.target.value)}
                        />
                        <span className='k-unit'>%</span>
                    </span>
                    <span className={lineOk ? 'k-hint' : 'k-error'}>
                        {lineOk ? t.lineHint(fallback) : t.lineInvalid}
                    </span>
                </div>
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
}

// --- Move ------------------------------------------------------------------------------------------------------------

/** In front of another machine its kind may be in front of: then its checklist for the new one. */
export function MoveDialog({cdn, onClose, onMoved}: {cdn: Cdn; onClose: () => void; onMoved: (cdn: Cdn) => void}) {
    const machines = useQuery(machinesQuery).data ?? []
    const [to, setTo] = useState('')
    const queryClient = useQueryClient()
    const choices = origins(machines, cdn.kind).filter((o) => o.name !== cdn.of)
    const move = useMutation({
        mutationFn: () => moveCdn(cdn.id, to),
        onSuccess: async (moved) => {
            await machinesChanged(queryClient)
            toast({title: t.moved(cdnLabel(moved), to), tone: 'success'})
            onMoved(moved)
        },
        onError: notifyError,
    })
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            size='md'
            title={t.moveTitle(cdnLabel(cdn))}
            description={t.moveText(cdn.of)}
            note={en.machine.toDraft}
            footer={
                <>
                    <Button
                        variant='ghost'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        variant='primary'
                        disabled={!choices.some((o) => o.name === to && !o.why)}
                        loading={move.isPending}
                        onClick={() => move.mutate()}
                    >
                        {t.move}
                    </Button>
                </>
            }
        >
            <div className='k-field'>
                <span className='k-label'>{t.moveTo}</span>
                <Picker
                    aria-label={t.moveTo}
                    className='cd-picker'
                    value={to}
                    placeholder={cdn.kind === 'door' ? t.ofPickRelay : t.ofPick}
                    onChange={setTo}
                    options={choices.map((o) => ({value: o.name, disabled: !!o.why, hint: o.why}))}
                />
            </div>
        </DialogFrame>
    )
}
