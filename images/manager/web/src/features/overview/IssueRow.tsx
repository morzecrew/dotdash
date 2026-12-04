// ponytail: local copy until shared IssueRow lands; then import it
import {CircleX, TriangleAlert} from 'lucide-react'
import type {ReactNode} from 'react'

type Props = {
    tone: 'warn' | 'bad'
    title: ReactNode
    /** One line of evidence: what was read, since when. */
    evidence?: ReactNode
    /** The machines it names, as links. */
    links?: ReactNode
    /** The one way in. */
    action?: ReactNode
}

/** One thing that needs you: its tone, a title, a line of evidence, the machines it names, one way in. */
export function IssueRow({tone, title, evidence, links, action}: Props) {
    const Icon = tone === 'bad' ? CircleX : TriangleAlert
    return (
        <div className={`k-issue k-issue--${tone}`}>
            <span className='k-issue__icon'>
                <Icon className='k-icon' />
            </span>
            <div className='k-issue__main'>
                <span className='k-issue__title'>{title}</span>
                {evidence && <span className='k-issue__evidence'>{evidence}</span>}
                {links && <div className='k-issue__links'>{links}</div>}
            </div>
            {action && <div className='k-issue__actions'>{action}</div>}
        </div>
    )
}
