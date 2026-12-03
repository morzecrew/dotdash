import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
    type Tone,
} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {ChevronDown} from 'lucide-react'

import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'

import {deploymentsQuery, type Deployment} from './api'

const t = en.deployments
type State = Deployment['machines'][number]['state']

const TONE: Record<State, Tone | undefined> = {
    sent: 'info',
    applied: 'success',
    superseded: undefined,
    refused: 'danger',
    failed: 'danger',
}

/** Each time documents went out, newest first: published is not applied, so each machine's part says which. */
export function Deployments() {
    const deployments = useQuery(deploymentsQuery).data ?? []
    if (!deployments.length) return null
    return (
        <Card>
            <CardHeader>
                <CardTitle>{t.title}</CardTitle>
                <CardDescription>{t.description}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-1'>
                {deployments.map((d) => (
                    <DeploymentRow
                        key={`${d.at}-${d.cause}`}
                        deployment={d}
                    />
                ))}
            </CardContent>
        </Card>
    )
}

function DeploymentRow({deployment: d}: {deployment: Deployment}) {
    const count = (state: State) => d.machines.filter((m) => m.state === state).length
    const states = (['applied', 'sent', 'superseded', 'refused', 'failed'] as const).filter((s) => count(s))
    return (
        <Collapsible>
            <CollapsibleTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    className='group h-auto w-full justify-start gap-2 py-1.5 text-left'
                >
                    <ChevronDown className='transition-transform group-data-[state=open]:rotate-180' />
                    <span className='w-24 shrink-0 text-(--mz-text-dim)'>{ago(d.at)}</span>
                    <span className='font-medium'>{t.causes[d.cause]}</span>
                    {d.revision != null && <span className='text-(--mz-text-dim)'>{t.revision(d.revision)}</span>}
                    <span className='ml-auto flex flex-wrap gap-1'>
                        {states.map((s) => (
                            <Badge
                                key={s}
                                variant='soft'
                                tone={TONE[s]}
                            >
                                {count(s)} {t.states[s]}
                            </Badge>
                        ))}
                    </span>
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <ul className='flex flex-col gap-2 py-2 pl-8'>
                    {d.machines.map((m) => (
                        <li
                            key={m.name}
                            className='flex flex-col gap-1 text-sm'
                        >
                            <div className='flex flex-wrap items-baseline gap-2'>
                                <Link
                                    to='/machines/$name'
                                    params={{name: m.name}}
                                    className='font-medium hover:text-(--mz-primary-text)'
                                >
                                    {m.name}
                                </Link>
                                <Badge
                                    variant='soft'
                                    tone={TONE[m.state]}
                                >
                                    {t.states[m.state]}
                                </Badge>
                                {m.serial != null && (
                                    <span className='text-xs text-(--mz-text-dim)'>{t.serial(m.serial)}</span>
                                )}
                                {m.at != null && <span className='text-xs text-(--mz-text-dim)'>{ago(m.at)}</span>}
                                {m.why && <span className='text-xs text-(--mz-warning-text)'>{m.why}</span>}
                            </div>
                            {!!m.changes?.length && (
                                <ul className='font-mono text-xs text-(--mz-text-dim)'>
                                    {m.changes.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ul>
                            )}
                        </li>
                    ))}
                </ul>
            </CollapsibleContent>
        </Collapsible>
    )
}
