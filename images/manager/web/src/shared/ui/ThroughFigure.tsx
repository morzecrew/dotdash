import {Sparkline} from './Sparkline'

type Props = {
    /** In %, one decimal. */
    share: number
    /** Each step's share in %, oldest first, nulls where nothing was read: the sparkline. */
    trend?: (number | null)[]
    /** The sparkline's colour: a CDN's state, a machine's health. */
    tone?: 'warn' | 'bad'
    /** A dashed line at this %, where the trend crosses it. */
    threshold?: number
    /** Under its line: the figure red too. */
    under?: boolean
}

/** A share through in a list's cell: its trend, faded under the line, then the figure. */
export function ThroughFigure({share, trend, tone, threshold, under}: Props) {
    return (
        <span className='k-through'>
            {trend && (
                <Sparkline
                    values={trend}
                    tone={tone}
                    threshold={threshold}
                />
            )}
            <span className={under ? 'k-status--bad' : undefined}>
                <span className='k-t-figure'>{share}</span>
                <span className='k-unit'>%</span>
            </span>
        </span>
    )
}
