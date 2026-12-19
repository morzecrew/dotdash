import {cn} from '@morze/ui'
import {ChevronDown, GripVertical, Pencil, Plus, Trash2} from 'lucide-react'
import {Fragment, useId, useState} from 'react'

import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'

import {
    blank,
    hasIpv6,
    isProxy,
    parse,
    serialize,
    WAYS,
    withIpv6,
    type Problem,
    type Upstream,
    type Way,
} from './upstreams'

const m = en.machine

type Mode = 'rows' | 'lines'

/**
 * A server's upstreams for its install: Rows, a list in order where Edit unfolds one row into the fields its way out
 * needs, or Lines, the secret's text for pasting. value is the text either way, which goes into the script alone;
 * problems, the lines that don't read, from switching to Rows or from the dialog's submit.
 */
export function UpstreamsField({
    value,
    onChange,
    problems,
    onProblems,
}: {
    value: string
    onChange: (text: string) => void
    problems: Problem[]
    onProblems: (problems: Problem[]) => void
}) {
    const id = useId()
    const [mode, setMode] = useState<Mode>('rows')
    const [rows, setRows] = useState<Upstream[]>([])
    const [open, setOpen] = useState<number | null>(null)
    const [drag, setDrag] = useState<number | null>(null)
    const put = (next: Upstream[]) => {
        setRows(next)
        onChange(serialize(next))
        onProblems([])
    }
    const switchTo = (next: Mode) => {
        if (next === 'rows') {
            const got = parse(value)
            if ('problems' in got) {
                onProblems(got.problems)
                return
            }
            setRows(got.rows)
            setOpen(null)
        }
        onProblems([])
        setMode(next)
    }
    const label = (i: number) => rows[i]?.name || m.upstreamN(i + 1)
    const remove = (i: number) => {
        put(rows.filter((_, j) => j !== i))
        setOpen((o) => (o === null || o === i ? null : o > i ? o - 1 : o))
    }
    const move = (from: number, to: number) => {
        const next = [...rows]
        next.splice(to, 0, ...next.splice(from, 1))
        put(next)
    }
    return (
        <div className='k-field mi-ups'>
            <div className='mi-ups__head'>
                <span
                    className='k-label'
                    id={`${id}-label`}
                >
                    {m.upstreams}
                </span>
                <SegmentedControl
                    aria-label={m.upstreamsAs}
                    value={mode}
                    onChange={switchTo}
                    options={[
                        {value: 'rows', label: m.rows},
                        {value: 'lines', label: m.lines},
                    ]}
                />
            </div>
            {mode === 'rows' ? (
                <>
                    {rows.length > 0 && (
                        <div
                            className='mi-ups__list'
                            aria-labelledby={`${id}-label`}
                        >
                            {rows.map((r, i) => (
                                // By place: the rows are the text's lines, in order, and the fields hold their values.
                                <Fragment key={i}>
                                    <div
                                        className={cn(
                                            'mi-ups__row',
                                            open === i && 'is-open',
                                            drag === i && 'is-dragged',
                                        )}
                                        draggable={open === null}
                                        onDragStart={(e) => {
                                            e.dataTransfer.effectAllowed = 'move'
                                            e.dataTransfer.setData('text/plain', '')
                                            setDrag(i)
                                        }}
                                        onDragOver={(e) => {
                                            if (drag !== null) e.preventDefault()
                                        }}
                                        onDrop={(e) => {
                                            e.preventDefault()
                                            if (drag !== null && drag !== i) move(drag, i)
                                            setDrag(null)
                                        }}
                                        onDragEnd={() => setDrag(null)}
                                    >
                                        <GripVertical className='k-icon mi-ups__grip' />
                                        <span className='mi-ups__name'>{label(i)}</span>
                                        <span className='mi-ups__meta'>
                                            {m.ways[r.way]}
                                            {r.way !== 'openvpn' && r.way !== 'direct' && r.address && (
                                                <>
                                                    {' · '}
                                                    <span className='font-mono'>{r.address}</span>
                                                </>
                                            )}
                                        </span>
                                        {isProxy(r.way) && r.warm && (
                                            <span className='k-tag k-tag--info'>{m.warmTag(r.warm)}</span>
                                        )}
                                        {hasIpv6(r) && <span className='k-tag'>IPv6</span>}
                                        {open === i ? (
                                            <Button
                                                size='sm'
                                                onClick={() => setOpen(null)}
                                            >
                                                {m.done}
                                            </Button>
                                        ) : (
                                            <>
                                                <Button
                                                    variant='ghost'
                                                    size='sm'
                                                    icon
                                                    aria-label={m.editUpstream(label(i))}
                                                    onClick={() => setOpen(i)}
                                                >
                                                    <Pencil className='k-icon' />
                                                </Button>
                                                <Button
                                                    variant='ghost'
                                                    size='sm'
                                                    icon
                                                    aria-label={m.removeUpstream(label(i))}
                                                    onClick={() => remove(i)}
                                                >
                                                    <Trash2 className='k-icon' />
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                    {open === i && (
                                        <RowFields
                                            id={`${id}-${i}`}
                                            row={r}
                                            set={(patch) => put(rows.map((x, j) => (j === i ? {...x, ...patch} : x)))}
                                        />
                                    )}
                                </Fragment>
                            ))}
                        </div>
                    )}
                    <div className='mi-ups__foot'>
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={() => {
                                put([...rows, blank()])
                                setOpen(rows.length)
                            }}
                        >
                            <Plus className='k-icon k-icon--sm' />
                            {m.addUpstream}
                        </Button>
                        <span className='k-hint'>{m.neverKept}</span>
                    </div>
                </>
            ) : (
                <>
                    <textarea
                        className='st-textarea mi-ups__lines'
                        aria-labelledby={`${id}-label`}
                        rows={4}
                        spellCheck={false}
                        autoComplete='off'
                        value={value}
                        aria-invalid={problems.length > 0}
                        onChange={(e) => {
                            onChange(e.target.value)
                            onProblems([])
                        }}
                    />
                    <span className='k-hint'>{m.linesHint}</span>
                </>
            )}
            {problems.map((p) => (
                <span
                    key={p.line}
                    className='k-error'
                >
                    {mode === 'lines' ? m.lineBad(p.line, p.why) : m.rowBad(label(p.line - 1), p.why)}
                </span>
            ))}
        </div>
    )
}

/** The fields one row's way out needs, unfolded under it: a proxy's login and warm, WireGuard's keys, OpenVPN's config. */
function RowFields({id, row, set}: {id: string; row: Upstream; set: (patch: Partial<Upstream>) => void}) {
    const text = (
        key: keyof Upstream,
        label: string,
        look: {secret?: boolean; mono?: boolean; wide?: boolean; placeholder?: string} = {},
    ) => (
        <div className={cn('k-field', look.wide && 'mi-ups__wide')}>
            <label
                className='k-label'
                htmlFor={`${id}-${key}`}
            >
                {label}
            </label>
            <input
                id={`${id}-${key}`}
                className={cn('k-input', look.mono && 'font-mono text-[13px]')}
                type={look.secret ? 'password' : 'text'}
                autoComplete='off'
                spellCheck={false}
                placeholder={look.placeholder}
                value={row[key]}
                onChange={(e) => set({[key]: e.target.value})}
            />
        </div>
    )
    return (
        <div className='mi-ups__fields'>
            {text('name', m.upstreamName)}
            <div className='k-field'>
                <label
                    className='k-label'
                    htmlFor={`${id}-way`}
                >
                    {m.wayOut}
                </label>
                <div className='k-select-wrap'>
                    <select
                        id={`${id}-way`}
                        className='k-select'
                        value={row.way}
                        onChange={(e) => set({way: e.target.value as Way})}
                    >
                        {WAYS.map((w) => (
                            <option
                                key={w}
                                value={w}
                            >
                                {m.ways[w]}
                            </option>
                        ))}
                    </select>
                    <ChevronDown className='k-icon' />
                </div>
            </div>
            {isProxy(row.way) && (
                <>
                    {text('address', m.upstreamAddress, {mono: true, wide: true, placeholder: 'host:port'})}
                    {text('user', m.user)}
                    {text('password', m.password, {secret: true})}
                    <div className='k-field'>
                        <label
                            className='k-label'
                            htmlFor={`${id}-warm`}
                        >
                            {m.warm}
                        </label>
                        <div className='mi-ups__warm'>
                            <input
                                id={`${id}-warm`}
                                className='k-input'
                                type='number'
                                min={1}
                                max={16}
                                value={row.warm}
                                onChange={(e) => set({warm: e.target.value})}
                            />
                            <span className='k-hint'>{m.warmHint}</span>
                        </div>
                    </div>
                </>
            )}
            {row.way === 'wireguard' && (
                <>
                    {text('address', m.endpoint, {mono: true, placeholder: 'host:port'})}
                    {text('privateKey', m.privateKey, {secret: true, mono: true})}
                    {text('publicKey', m.peerKey, {mono: true})}
                    {text('tunnel', m.tunnelAddress, {mono: true, placeholder: '10.0.0.2/32'})}
                </>
            )}
            {row.way === 'openvpn' && text('config', m.config, {secret: true, mono: true, wide: true})}
            <label className='k-checkline mi-ups__ipv6'>
                <input
                    type='checkbox'
                    className='k-check'
                    checked={hasIpv6(row)}
                    onChange={(e) => set({group: withIpv6(row, e.target.checked)})}
                />
                {m.forIpv6}
            </label>
        </div>
    )
}
