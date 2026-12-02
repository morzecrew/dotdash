import {
    Badge,
    Button,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    PageHeader,
    type Tone,
} from '@morze/ui'
import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {Download, FileText} from 'lucide-react'
import {useState} from 'react'

import {download} from '@/features/backups/BackupsSettings'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {checksQuery, diagnosticsQuery, type Check} from './api'

const t = en.checks

/** unknown and n/a: the badge's own, plain. */
const TONE: Record<Check['state'], Tone | undefined> = {
    pass: 'success',
    warning: 'warning',
    fail: 'danger',
    unknown: undefined,
    na: undefined,
}
const AREAS = ['documents', 'recovery', 'machines', 'manager'] as const

/** Every check, by area, worst first within each: what it found, the machines it names, and how to fix it. */
export function ChecksPage() {
    const checks = useSuspenseQuery(checksQuery).data
    const count = (state: Check['state']) => checks.filter((c) => c.state === state).length
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
                meta={
                    <Badge
                        variant='soft'
                        tone={count('fail') ? 'danger' : count('warning') ? 'warning' : 'success'}
                    >
                        {t.summary(count('fail'), count('warning'))}
                    </Badge>
                }
                actions={<DiagnosticsButton />}
            />
            {AREAS.map((area) => {
                const here = checks.filter((c) => c.area === area)
                return (
                    here.length > 0 && (
                        <Card key={area}>
                            <CardHeader>
                                <CardTitle>{t.areas[area]}</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <ul className='flex flex-col divide-y divide-(--mz-border)'>
                                    {here.map((c) => (
                                        <CheckRow
                                            key={c.key}
                                            check={c}
                                        />
                                    ))}
                                </ul>
                            </CardContent>
                        </Card>
                    )
                )
            })}
        </div>
    )
}

function CheckRow({check: c}: {check: Check}) {
    return (
        <li className='flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0'>
            <div className='flex flex-wrap items-baseline gap-2'>
                <Badge
                    variant='soft'
                    tone={TONE[c.state]}
                    className='w-20 justify-center'
                >
                    {t.states[c.state]}
                </Badge>
                <span className='font-medium'>{c.title}</span>
                {c.at != null && <span className='text-xs text-(--mz-text-dim)'>{ago(c.at)}</span>}
            </div>
            <p className='text-sm'>{c.said}</p>
            {!!c.machines?.length && (
                <div className='flex flex-wrap gap-1.5'>
                    {c.machines.map((name) => (
                        <Link
                            key={name}
                            to='/machines/$name'
                            params={{name}}
                        >
                            <Badge variant='outline'>{name}</Badge>
                        </Link>
                    ))}
                </div>
            )}
            {c.fix && (
                <p className='text-sm text-(--mz-text-dim)'>
                    <span className='font-medium'>{t.fix}:</span> {c.fix}
                </p>
            )}
        </li>
    )
}

/** The diagnostics report, previewed exactly as it saves, then downloaded as Markdown or JSON. */
function DiagnosticsButton() {
    const [open, setOpen] = useState(false)
    const report = useQuery({...diagnosticsQuery, enabled: open}).data
    return (
        <>
            <Button
                variant='secondary'
                onClick={() => setOpen(true)}
            >
                <FileText />
                {t.diagnostics}
            </Button>
            <Dialog
                open={open}
                onOpenChange={setOpen}
            >
                <DialogContent className='sm:max-w-3xl'>
                    <DialogHeader>
                        <DialogTitle>{t.diagnostics}</DialogTitle>
                        <DialogDescription>{t.diagnosticsDescription}</DialogDescription>
                    </DialogHeader>
                    <pre className='max-h-[60vh] overflow-auto rounded-md border border-(--mz-border) p-3 font-mono text-xs whitespace-pre-wrap'>
                        {report?.markdown ?? t.loading}
                    </pre>
                    <DialogFooter>
                        <Button
                            variant='secondary'
                            disabled={!report}
                            onClick={() =>
                                report &&
                                download('dotdash-diagnostics.json', JSON.stringify(report.report, null, 2) + '\n')
                            }
                        >
                            <Download />
                            JSON
                        </Button>
                        <Button
                            disabled={!report}
                            onClick={() => report && download('dotdash-diagnostics.md', report.markdown)}
                        >
                            <Download />
                            Markdown
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
