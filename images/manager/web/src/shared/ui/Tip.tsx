import {cn, Tooltip, TooltipContent, TooltipTrigger} from '@morze/ui'
import type {ReactNode} from 'react'

type Side = 'top' | 'right' | 'bottom' | 'left'

/** The kit's tooltip on a trigger of its own: an icon button's name, a collapsed sidebar's items. */
export function Hint({content, side, children}: {content: ReactNode; side?: Side; children: ReactNode}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent
                side={side}
                className='k-tooltip'
            >
                {content}
            </TooltipContent>
        </Tooltip>
    )
}

/**
 * A term or a cell that explains itself, in place of a legend or a footnote: a dotted underline, and the explanation
 * ("412 ms · slow, over 300 ms") on hover and on keyboard focus.
 */
export function Tip({
    content,
    side,
    className,
    children,
}: {
    content: ReactNode
    side?: Side
    className?: string
    children: ReactNode
}) {
    return (
        <Hint
            content={content}
            side={side}
        >
            <span
                tabIndex={0}
                className={cn('k-tip', className)}
            >
                {children}
            </span>
        </Hint>
    )
}
