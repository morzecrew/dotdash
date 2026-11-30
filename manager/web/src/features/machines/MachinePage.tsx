import {Badge, Card, CardContent, CardHeader, CardTitle, PageHeader} from '@morze/ui'
import {useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ChevronLeft} from 'lucide-react'
import type {ReactNode} from 'react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {machineQuery} from './api'
import {CertDays, DocumentBadge, PathChips, StatusDot} from './badges'
import {MachineSettingsCard} from './MachineEdit'
import {TicketsCard} from './Tickets'

const t = en.machines
const f = t.fields

function Fields({children}: {children: ReactNode}) {
    return <dl className='grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2.5 text-sm'>{children}</dl>
}

function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <>
            <dt className='text-(--mz-text-dim)'>{label}</dt>
            <dd className='min-w-0 break-words'>{children ?? t.none}</dd>
        </>
    )
}

const when = (at?: number | null) => (at ? ago(at) : null)

export function MachinePage({name}: {name: string}) {
    const m = useSuspenseQuery(machineQuery(name)).data
    return (
        <div className='flex flex-col gap-6'>
            <Link
                to='/machines'
                className='flex w-fit items-center gap-1 text-sm text-(--mz-text-dim) hover:text-(--mz-text)'
            >
                <ChevronLeft className='size-4' />
                {t.back}
            </Link>
            <PageHeader
                as='h1'
                title={
                    <span className='flex items-center gap-3'>
                        <StatusDot machine={m} />
                        {m.name}
                    </span>
                }
                meta={
                    <>
                        <Badge variant='soft'>{m.kind}</Badge>
                        {!m.live && <Badge variant='outline'>{t.draft}</Badge>}
                        {!m.joined && <Badge variant='outline'>{t.notJoined}</Badge>}
                        {m.own_credentials && <Badge variant='soft'>{en.machine.ownCredential}</Badge>}
                        {m.burnt && (
                            <Badge
                                variant='solid'
                                tone='danger'
                            >
                                {t.burnt}
                            </Badge>
                        )}
                    </>
                }
                description={m.groups.length ? `${f.groups}: ${m.groups.join(', ')}` : undefined}
            />
            <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
                <Card>
                    <CardHeader>
                        <CardTitle>{t.sections.release}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Fields>
                            <Row label={f.release}>{m.release && <code className='font-mono'>{m.release}</code>}</Row>
                            <Row label={f.staged}>{m.staged && <code className='font-mono'>{m.staged}</code>}</Row>
                        </Fields>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>{t.sections.document}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Fields>
                            <Row label={f.document}>
                                <DocumentBadge machine={m} />
                            </Row>
                            <Row label={f.expires}>{when(m.expires_at)}</Row>
                        </Fields>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>{t.sections.health}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Fields>
                            <Row label={f.health}>
                                <span className={m.down ? 'text-(--mz-danger-text)' : undefined}>{m.health}</span>
                            </Row>
                            <Row label={f.seen}>{m.seen}</Row>
                        </Fields>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>{t.sections.facts}</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Fields>
                            <Row label={f.factsAt}>{when(m.facts_at)}</Row>
                            <Row label={f.cert}>
                                <CertDays days={m.cert_days} />
                            </Row>
                            <Row label={f.problems}>
                                {m.problems?.length ? (
                                    <ul className='flex flex-col gap-1 text-(--mz-warning-text)'>
                                        {m.problems.map((p) => (
                                            <li key={p}>{p}</li>
                                        ))}
                                    </ul>
                                ) : null}
                            </Row>
                        </Fields>
                    </CardContent>
                </Card>
                {m.kind === 'canary' ? (
                    <Card>
                        <CardHeader>
                            <CardTitle>{t.sections.canary}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Fields>
                                <Row label={f.watches}>
                                    {m.watches && (
                                        <Link
                                            to='/machines/$name'
                                            params={{name: m.watches}}
                                            className='text-(--mz-primary-text) hover:underline'
                                        >
                                            {m.watches}
                                        </Link>
                                    )}
                                </Row>
                                <Row label={f.readingAt}>{when(m.reading_at)}</Row>
                                <Row label={f.internet}>
                                    {m.internet == null ? null : (
                                        <Badge
                                            variant='soft'
                                            tone={m.internet ? 'success' : 'danger'}
                                        >
                                            {m.internet ? t.yes : t.no}
                                        </Badge>
                                    )}
                                </Row>
                            </Fields>
                        </CardContent>
                    </Card>
                ) : (
                    <Card>
                        <CardHeader>
                            <CardTitle>{t.sections.paths}</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {m.burnt || Object.keys(m.paths ?? {}).length ? (
                                <PathChips machine={m} />
                            ) : (
                                <p className='text-sm text-(--mz-text-dim)'>{t.noPaths}</p>
                            )}
                        </CardContent>
                    </Card>
                )}
            </div>
            <div className='grid gap-4 xl:grid-cols-2'>
                <TicketsCard machine={m} />
                <MachineSettingsCard machine={m} />
            </div>
        </div>
    )
}
