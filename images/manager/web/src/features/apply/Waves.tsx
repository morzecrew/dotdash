import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {CircleStop, FastForward, KeyRound, Server} from 'lucide-react'
import {useState} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import '@/features/devices/devices.css'
import {machinesQuery, shownName} from '@/features/machines/api'
import {draftChanged} from '@/features/network/api'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {IssueRow} from '@/shared/ui/IssueRow'
import {KIND_ICON, MachineTag} from '@/shared/ui/MachineTag'
import {toast} from '@/shared/ui/Toast'
import {useNow} from '@/shared/useNow'

import {goOn, rolloutQuery, stopRollout, type Rollout} from './api'

const t = en.waves

/** The release a rollout sends: "0.29.0". */
const releaseOf = (r: Rollout) => [...new Set(Object.values(r.to))].sort().join(', ')

/** Waves in a line: "a1 b1 · a2 · r1 r2 · c1". */
export const inLine = (waves: string[][]) => waves.map((w) => w.join(' ')).join(' · ')

/** The release going out in waves, while one does: the query, polled every 10 seconds then. */
export const useRollout = () => useQuery(rolloutQuery).data ?? null

/**
 * The release going out in waves as one issue row, blue while it goes and amber once paused, with why: the wave it
 * stands at and when it went, its machines, the waves after; Go on now and Stop. In a `<ul className='k-rows'>`.
 */
export function WavesRow({rollout: r, level}: {rollout: Rollout; level?: 2 | 3}) {
    const machines = useQuery(machinesQuery).data ?? []
    useNow()
    const to = releaseOf(r)
    const rest = r.waves.slice(r.wave + 1)
    return (
        <IssueRow
            tone={r.paused ? 'warn' : 'info'}
            toneLabel={r.paused ? t.tones.paused : t.tones.updating}
            title={r.paused ? t.paused(to) : t.updating(to)}
            meta={
                // Each part whole when the head wraps, in a narrow card.
                <>
                    <span className='whitespace-nowrap'>{t.wave(r.wave + 1, r.waves.length)}</span> ·{' '}
                    <span className='whitespace-nowrap'>{t.sent(ago(r.since))}</span>
                </>
            }
            evidence={r.paused}
            links={
                <>
                    {(r.waves[r.wave] ?? []).map((name) => {
                        const m = machines.find((x) => x.name === name)
                        return (
                            <MachineTag
                                key={name}
                                name={name}
                                kind={m?.kind}
                                label={m && shownName(m)}
                            />
                        )
                    })}
                    {rest.length > 0 && <span className='k-muted'>{t.then(inLine(rest))}</span>}
                </>
            }
            actions={<Controls rollout={r} />}
            level={level}
        />
    )
}

const stepUpNote = (
    <>
        <KeyRound className='k-icon k-icon--sm' />
        {en.apply.asksStepUp}
    </>
)

/** Go on now (not on the last wave, which Stop ends as well) and Stop, each asked once, then the step-up. */
function Controls({rollout: r}: {rollout: Rollout}) {
    const machines = useQuery(machinesQuery).data ?? []
    const stepUp = useStepUp()
    const queryClient = useQueryClient()
    const [asking, setAsking] = useState<'next' | 'stop' | null>(null)
    const n = r.waves.length
    const next = r.waves[r.wave + 1]
    const held = r.waves.slice(r.wave + 1).flat()
    const after = () =>
        Promise.all([
            draftChanged(queryClient),
            ...['rollout', 'deployments', 'activity', 'machines', 'network'].map((key) =>
                queryClient.invalidateQueries({queryKey: [key]}),
            ),
        ])
    const goOnNow = useMutation({
        mutationFn: () => stepUp(() => goOn(r.wave)),
        onSuccess: async () => {
            await after()
            toast({title: t.wentOn(r.wave + 2, n), icon: FastForward})
        },
        onError: notifyError,
    })
    const stop = useMutation({
        mutationFn: () => stepUp(stopRollout),
        onSuccess: async () => {
            await after()
            toast({title: t.stopped, icon: CircleStop})
        },
        onError: notifyError,
    })
    return (
        <>
            {next && (
                <Button
                    variant='secondary'
                    size='sm'
                    loading={goOnNow.isPending}
                    onClick={() => setAsking('next')}
                >
                    <FastForward className='k-icon k-icon--sm' />
                    {t.goOn}
                </Button>
            )}
            <Button
                variant='ghost'
                size='sm'
                loading={stop.isPending}
                onClick={() => setAsking('stop')}
            >
                <CircleStop className='k-icon k-icon--sm' />
                {t.stop}
            </Button>
            <ConfirmDialog
                open={asking === 'next'}
                onOpenChange={(open) => setAsking(open ? 'next' : null)}
                size='md'
                title={t.goOnTitle(r.wave + 2, n)}
                description={t.goOnDescription(next ?? [])}
                confirm={t.goOn}
                icon={FastForward}
                note={stepUpNote}
                onConfirm={() => goOnNow.mutate()}
            />
            <ConfirmDialog
                open={asking === 'stop'}
                onOpenChange={(open) => setAsking(open ? 'stop' : null)}
                size='md'
                title={t.stopTitle}
                description={held.length ? t.stopDescription : t.stopNothing}
                confirm={t.stop}
                icon={CircleStop}
                danger
                note={stepUpNote}
                onConfirm={() => stop.mutate()}
            >
                {held.length > 0 && (
                    <div className='k-rows k-publish-machines'>
                        {held.map((name) => {
                            const Kind = KIND_ICON[machines.find((m) => m.name === name)?.kind ?? ''] ?? Server
                            const was = r.was[name]
                            return (
                                <div
                                    key={name}
                                    className='k-row'
                                >
                                    <span className='k-row__lead'>
                                        <Kind className='k-icon' />
                                    </span>
                                    <span className='k-row__main'>
                                        <span className='k-row__title'>{name}</span>
                                    </span>
                                    <span className='k-row__end k-hint'>
                                        {was && was !== 'hold' ? t.staysOn(was) : was ? t.holds : t.holdsTimer}
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                )}
            </ConfirmDialog>
        </>
    )
}
