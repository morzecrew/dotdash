import {
    Badge,
    Card,
    Empty,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
    PageHeader,
    Stat,
    StatGroup,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@morze/ui'
import {useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ArrowRight, Server} from 'lucide-react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {machinesQuery, type Machine} from './api'
import {CertDays, DocumentBadge, PathChips, StatusDot} from './badges'
import {CERT_WARN, verdict} from './health'
import {AddMachineDialog, useChoices} from './MachineEdit'
import {TakeOverDialog} from './Tickets'

const t = en.machines

export function MachinesPage() {
    const machines = useSuspenseQuery(machinesQuery).data
    const choices = useChoices()
    const verdicts = machines.map(verdict)
    const attention = verdicts.filter((v) => v === 'warn' || v === 'bad').length
    const certs = machines.filter((m) => m.cert_days != null && m.cert_days < CERT_WARN).length
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                actions={
                    <>
                        <TakeOverDialog choices={choices} />
                        <AddMachineDialog />
                    </>
                }
            />
            <StatGroup
                aria-label={t.title}
                minItemWidth={170}
            >
                <Stat
                    label={t.total}
                    value={machines.length}
                />
                <Stat
                    label={t.healthy}
                    value={verdicts.filter((v) => v === 'ok').length}
                    tone='success'
                />
                <Stat
                    label={t.attention}
                    value={attention}
                    tone={attention ? 'danger' : undefined}
                />
                <Stat
                    label={t.certs}
                    value={certs}
                    tone={certs ? 'warning' : undefined}
                />
            </StatGroup>
            {machines.length === 0 ? (
                <Card>
                    <Empty>
                        <EmptyMedia>
                            <Server />
                        </EmptyMedia>
                        <EmptyTitle>{t.empty}</EmptyTitle>
                        <EmptyDescription>{t.emptyDescription}</EmptyDescription>
                    </Empty>
                </Card>
            ) : (
                <MachinesTable machines={machines} />
            )}
        </div>
    )
}

function MachinesTable({machines}: {machines: Machine[]}) {
    const c = t.columns
    return (
        <Card className='p-0'>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead pinned>{c.name}</TableHead>
                        <TableHead>{c.release}</TableHead>
                        <TableHead>{c.document}</TableHead>
                        <TableHead>{c.health}</TableHead>
                        <TableHead>{c.seen}</TableHead>
                        <TableHead numeric>{c.cert}</TableHead>
                        <TableHead>{c.paths}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {machines.map((m) => (
                        <TableRow key={m.name}>
                            <TableCell pinned>
                                <div className='flex items-center gap-3'>
                                    <StatusDot machine={m} />
                                    <div className='flex min-w-0 flex-col'>
                                        <Link
                                            to='/machines/$name'
                                            params={{name: m.name}}
                                            className='font-medium hover:text-(--mz-primary-text)'
                                        >
                                            {m.name}
                                        </Link>
                                        <span className='flex items-center gap-1.5 text-xs whitespace-nowrap text-(--mz-text-dim)'>
                                            {m.kind}
                                            {m.groups.length > 0 && <span>· {m.groups.join(', ')}</span>}
                                            {!m.live && <Badge variant='outline'>{t.draft}</Badge>}
                                            {!m.joined && <Badge variant='outline'>{t.notJoined}</Badge>}
                                        </span>
                                    </div>
                                </div>
                            </TableCell>
                            <TableCell>
                                <span className='font-mono text-xs'>{m.release ?? t.none}</span>
                                {m.staged && m.staged !== m.release && (
                                    <span className='flex items-center gap-1 text-xs text-(--mz-info-text)'>
                                        <ArrowRight className='size-3' />
                                        {t.staged(m.staged)}
                                    </span>
                                )}
                            </TableCell>
                            <TableCell>
                                <DocumentBadge machine={m} />
                            </TableCell>
                            <TableCell>
                                {/* Its fleet row's own word: "STALE, row 4h ago" when it went quiet. */}
                                <span
                                    className={`text-xs whitespace-nowrap ${m.down ? 'text-(--mz-danger-text)' : 'text-(--mz-text-dim)'}`}
                                >
                                    {m.health}
                                </span>
                            </TableCell>
                            <TableCell>
                                <span className='flex flex-col text-xs whitespace-nowrap'>
                                    <span>{m.seen ?? t.none}</span>
                                    <span className='text-(--mz-text-dim)'>
                                        {m.facts_at ? t.factsAt(ago(m.facts_at)) : t.noFacts}
                                    </span>
                                </span>
                            </TableCell>
                            <TableCell numeric>
                                <CertDays days={m.cert_days} />
                            </TableCell>
                            <TableCell>
                                <PathChips machine={m} />
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </Card>
    )
}
