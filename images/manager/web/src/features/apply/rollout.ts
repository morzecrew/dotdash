import type {Machine} from '@/features/machines/api'

import type {Deployment} from './api'

/**
 * A machine's part of a rollout: took its document, refused it, still to, a later one first, or never sent it; or took
 * it and installs the release it names (its MachineView.updating), as its own page says.
 */
export type Step = 'applied' | 'updating' | 'refused' | 'waiting' | 'superseded' | 'failed'

export type Row = {
    name: string
    kind: string
    serial: number | null
    step: Step
    why: string | null
    at: number | null
}

export type Rollout = {
    rows: Row[]
    /** Of the documents that went out, how many a machine has taken or refused. */
    done: number
    of: number
    refused: number
    /** On top of Apply: a machine still to pick its document up, or the last one did within LINGER. */
    active: boolean
}

/** How long a finished rollout stays on top of Apply before it folds into the history; seconds. */
export const LINGER = 600

/**
 * Each machine's part of a deployment, as the log has it, its row read again for what the log hasn't settled yet
 * (it does at each round): the same rule as app.deployments.settle, so the two never disagree.
 */
export function rollout(d: Deployment, machines: Machine[], now: number): Rollout {
    const by = new Map(machines.map((m) => [m.name, m]))
    const settled = d.machines.map((s): Row => {
        const row: Row = {
            name: s.name,
            kind: s.kind,
            serial: s.serial ?? null,
            step: s.state === 'sent' ? 'waiting' : s.state,
            why: s.why ?? null,
            at: s.at ?? null,
        }
        const sync = by.get(s.name)?.sync
        if (row.step !== 'waiting' || row.serial == null || !sync) return row
        const applied = sync.applied?.serial ?? 0
        const refused = sync.refused?.serial ?? 0
        if (refused === row.serial) {
            return {
                ...row,
                step: 'refused',
                why: sync.refused?.why ?? sync.refused?.step ?? null,
                at: sync.refused?.at ?? null,
            }
        }
        if (applied >= row.serial) {
            return {...row, step: applied === row.serial ? 'applied' : 'superseded', at: sync.applied?.at ?? null}
        }
        if (refused > row.serial) return {...row, step: 'superseded', at: sync.refused?.at ?? null}
        return row
    })
    // Taken, but the release it names still installing: not done until its page says so.
    const rows = settled.map((r): Row => {
        const updating = r.step === 'applied' ? by.get(r.name)?.updating : null
        return updating ? {...r, step: 'updating', why: updating} : r
    })
    const sent = rows.filter((r) => r.step !== 'failed')
    const done = sent.filter((r) => r.step !== 'waiting' && r.step !== 'updating').length
    const last = Math.max(d.at, ...rows.map((r) => r.at ?? 0))
    return {
        rows,
        done,
        of: sent.length,
        refused: rows.filter((r) => r.step === 'refused').length,
        active: done < sent.length || now - last < LINGER,
    }
}
