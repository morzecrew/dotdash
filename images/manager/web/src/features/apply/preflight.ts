import type {MachineChanges} from './api'

export type Check = 'done' | 'todo' | 'waiting'

export type Preflight = {
    authority: Check
    kit: Check
    facts: Check
    /** Waiting for facts: taken over (Publish waits for them) or not (only its own document does). */
    takenOver: string[]
    waiting: string[]
    /** What blocks Publish that none of the rows above says: shown as the service words it, never dropped. */
    other: string[]
}

// The service's own lines (app.apply.preview), so each row reads what Publish itself checks.
const AUTHORITY = 'no bucket and authority yet'
const KIT = 'no recovery kit yet'

/** What Publish needs before it goes, from the preview's reasons it waits and each machine's state. */
export function preflight(blocked: string[], machines: MachineChanges[], recovery: string | null): Preflight {
    const facts = machines.filter((m) => m.state === 'waiting')
    const takenOver = facts.filter((m) => m.against === 'reported').map((m) => m.name)
    const known = (line: string) =>
        line.startsWith(AUTHORITY) ||
        line.startsWith(KIT) ||
        takenOver.some((n) => line.startsWith(`${n} was taken over`))
    return {
        authority: blocked.some((l) => l.startsWith(AUTHORITY)) ? 'todo' : 'done',
        kit: recovery === null || blocked.some((l) => l.startsWith(KIT)) ? 'todo' : 'done',
        facts: takenOver.length ? 'todo' : facts.length ? 'waiting' : 'done',
        takenOver,
        waiting: facts.filter((m) => m.against !== 'reported').map((m) => m.name),
        other: blocked.filter((l) => !known(l)),
    }
}
