import type {Tone} from '@/shared/ui/StatusText'

/**
 * One tone per state of a relay's leg to a group, or a line on the topology, wherever it shows: red for what stops it
 * (down, refused, blocked, an upstream gone), blue for one under way (starting), muted for a leg that waits on its
 * servers. A machine's own health is toned in one place too: machines/health healthOf.
 */
export const LINK_TONE: Record<string, Exclude<Tone, 'ok'>> = {
    down: 'bad',
    refused: 'bad',
    blocked: 'bad',
    gone: 'bad',
    starting: 'info',
    waits: 'unknown',
}
