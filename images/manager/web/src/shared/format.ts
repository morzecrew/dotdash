const relative = new Intl.RelativeTimeFormat('en', {numeric: 'auto'})
const narrow = new Intl.RelativeTimeFormat('en', {numeric: 'auto', style: 'narrow'})
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 30],
    ['month', 12],
    ['year', Infinity],
]

/** "3 minutes ago", "in 29 days": an epoch time in seconds against now. Short, "3m ago", for a table's cell. */
export function ago(seconds: number, now = Date.now() / 1000, short = false): string {
    const format = short ? narrow : relative
    let value = seconds - now
    for (const [unit, size] of STEPS) {
        if (Math.abs(value) < size) return format.format(Math.round(value), unit)
        value /= size
    }
    return format.format(Math.round(value), 'year')
}

/** An ISO date as a short local date and time. */
export const dateTime = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', {dateStyle: 'medium', timeStyle: 'short'})
