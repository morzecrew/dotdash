import {cn} from '@morze/ui'
import type {LucideIcon} from 'lucide-react'
import type {ReactNode} from 'react'

type Props = {
    icon: LucideIcon
    /** warn and bad tint the icon; an ok or pending entry stays grey. */
    tone?: 'warn' | 'bad'
    /** What happened: its lead in <strong>, the rest dim ("<strong>Published revision 42</strong> · 6 of 6 applied"). */
    children: ReactNode
    /** The muted line under it: where, and a link to look closer. */
    meta?: ReactNode
    /** When, at the end: "3 h ago", "04:12", "Yesterday 18:40". */
    time: ReactNode
}

/** One entry of a timeline, an `<li>` for an `<ol className='k-timeline'>`: an icon on the line, what, and when. */
export function ActivityRow({icon: Icon, tone, children, meta, time}: Props) {
    return (
        <li className={cn('k-tl', tone && `k-tl--${tone}`)}>
            <span className='k-tl__icon'>
                <Icon className='k-icon' />
            </span>
            <div className='k-tl__main'>
                <p className='k-tl__text'>{children}</p>
                {meta && <p className='k-tl__meta'>{meta}</p>}
            </div>
            <span className='k-tl__time'>{time}</span>
        </li>
    )
}
