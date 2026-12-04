import {cn} from '@morze/ui'
import type {ReactNode} from 'react'

import {Tip} from './Tip'

export type LegendItem = {
    key: string
    /** The sample drawn beside the word: a line, a dot. */
    mark?: ReactNode
    /** The word, short: "down", "live", "All 4 links live". */
    label: ReactNode
    /** How many the view draws; in 600 when the item has a problem's tone. */
    count?: number
    /** A problem's colour, or primary for the one accent a healthy view may show (a relay through another). */
    tone?: 'warn' | 'bad' | 'info' | 'primary'
    /** The long form, on hover and focus: what the state means and when it is drawn. */
    tip?: ReactNode
}

/**
 * What the view draws, and nothing it doesn't: the caller passes only the states on screen, problems first, and one
 * item when everything is in one state ("All 4 links live"). Each word explains itself in a Tip, so there is no
 * legend block at the foot.
 */
export function Legend({items, className, ...props}: {items: LegendItem[]; className?: string; 'aria-label'?: string}) {
    if (!items.length) return null
    return (
        <div
            role='group'
            aria-label={props['aria-label']}
            className={cn('k-legend', className)}
        >
            {items.map((i) => {
                const word = (
                    <>
                        {i.count != null && <>{i.tone && i.tone !== 'primary' ? <b>{i.count}</b> : i.count} </>}
                        {i.label}
                    </>
                )
                return (
                    <span
                        key={i.key}
                        className={cn(
                            'k-legend__item',
                            i.tone && (i.tone === 'primary' ? 'k-legend__item--primary' : `k-status--${i.tone}`),
                        )}
                    >
                        {i.mark}
                        {i.tip ? <Tip content={i.tip}>{word}</Tip> : word}
                    </span>
                )
            })}
        </div>
    )
}
