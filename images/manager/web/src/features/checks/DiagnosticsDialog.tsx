import {useQuery} from '@tanstack/react-query'
import {
    ChevronDown,
    ChevronUp,
    Download,
    EyeOff,
    FileText,
    Lock,
    Network,
    Server,
    Settings,
    ShieldCheck,
    Upload,
    type LucideIcon,
} from 'lucide-react'
import {useState} from 'react'

import {download} from '@/features/backups/BackupsSettings'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {Skeleton} from '@/shared/ui/EmptyState'

import {diagnosticsQuery} from './api'

const t = en.checks

/** The parts of the report the dialog counts from: the rest it only previews. */
type Report = {
    network?: {machines?: Record<string, number>; groups?: number; devices?: number}
    checks?: unknown[]
    deployments?: unknown[]
}

/**
 * The support snapshot before it saves: what goes in, which pseudonym stands for which machine (that table is the
 * operator's alone, never in the file), what never goes in, and the file itself, previewed as it saves.
 */
export function DiagnosticsDialog() {
    const [open, setOpen] = useState(false)
    const [preview, setPreview] = useState(true)
    const data = useQuery({...diagnosticsQuery, enabled: open}).data
    const report = data?.report as Report | undefined
    const machines = Object.values(report?.network?.machines ?? {}).reduce((a, b) => a + b, 0)
    const aliases = Object.entries(data?.aliases ?? {})
    const half = Math.ceil(aliases.length / 2)
    const bytes = data ? new Blob([data.markdown]).size : 0
    const Chevron = preview ? ChevronUp : ChevronDown
    const parts: [LucideIcon, string, string][] = [
        [
            Network,
            t.parts.network,
            t.partsSaid.network(machines, report?.network?.groups ?? 0, report?.network?.devices ?? 0),
        ],
        [Server, t.parts.machines, t.partsSaid.machines],
        [ShieldCheck, t.parts.checks, t.partsSaid.checks(report?.checks?.length ?? 0)],
        [Upload, t.parts.deployments, t.partsSaid.deployments(report?.deployments?.length ?? 0)],
        [Settings, t.parts.manager, t.partsSaid.manager],
    ]
    return (
        <DialogFrame
            open={open}
            onOpenChange={setOpen}
            size='lg'
            title={t.diagnostics}
            description={t.diagnosticsDescription}
            trigger={
                <Button variant='ghost'>
                    <FileText className='k-icon' />
                    {t.diagnostics}
                </Button>
            }
            noteIcon={FileText}
            note={data && t.file(t.kb(bytes))}
            footer={
                <>
                    <Button
                        variant='secondary'
                        disabled={!data}
                        onClick={() =>
                            data && download('dotdash-diagnostics.json', JSON.stringify(data.report, null, 2) + '\n')
                        }
                    >
                        <Download className='k-icon k-icon--sm' />
                        {t.downloadJson}
                    </Button>
                    <Button
                        variant='primary'
                        disabled={!data}
                        onClick={() => data && download('dotdash-diagnostics.md', data.markdown)}
                    >
                        <Download className='k-icon k-icon--sm' />
                        {t.downloadMarkdown}
                    </Button>
                </>
            }
        >
            {!data ? (
                <div className='flex flex-col gap-3'>
                    <Skeleton className='h-4 w-40' />
                    <Skeleton className='h-4 w-full' />
                    <Skeleton className='h-4 w-full' />
                    <Skeleton className='h-4 w-3/4' />
                </div>
            ) : (
                <>
                    <section className='ck-dsec'>
                        <h3 className='ck-dsec__title'>{t.goesIn}</h3>
                        <div className='k-rows k-rows--bare ck-parts'>
                            {parts.map(([Icon, name, said]) => (
                                <div
                                    key={name}
                                    className='k-row'
                                >
                                    <span className='k-row__lead'>
                                        <Icon className='k-icon' />
                                    </span>
                                    <span className='k-row__main'>
                                        <span className='k-row__title'>{name}</span>
                                    </span>
                                    <span className='k-row__end'>{said}</span>
                                </div>
                            ))}
                        </div>
                    </section>
                    {aliases.length > 0 && (
                        <section
                            className='ck-dsec'
                            aria-label={t.pseudonyms}
                        >
                            <h3 className='ck-dsec__title'>
                                <EyeOff className='k-icon k-icon--sm' />
                                {t.pseudonyms}
                            </h3>
                            <div className='ck-aliases'>
                                {[aliases.slice(0, half), aliases.slice(half)].map(
                                    (rows, i) =>
                                        rows.length > 0 && (
                                            <table
                                                key={i}
                                                className='ck-alias'
                                            >
                                                <thead>
                                                    <tr>
                                                        <th scope='col'>{t.here}</th>
                                                        <th scope='col'>{t.inFile}</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {rows.map(([real, pseudonym]) => (
                                                        <tr key={real}>
                                                            <td>{real}</td>
                                                            <td>{pseudonym}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        ),
                                )}
                            </div>
                            <p className='k-hint mt-2'>{t.aliasesHint}</p>
                        </section>
                    )}
                    <section className='ck-dsec'>
                        <div className='k-callout'>
                            <Lock className='k-icon' />
                            <span>
                                <strong>{t.neverLead}</strong> {t.never}
                            </span>
                        </div>
                    </section>
                    <section className='ck-dsec'>
                        <button
                            type='button'
                            className='k-toggle k-toggle--lead ck-preview'
                            aria-expanded={preview}
                            onClick={() => setPreview((v) => !v)}
                        >
                            {t.preview}
                            <Chevron className='k-icon' />
                        </button>
                        {preview && <pre className='ck-pre'>{data.markdown}</pre>}
                    </section>
                </>
            )}
        </DialogFrame>
    )
}
