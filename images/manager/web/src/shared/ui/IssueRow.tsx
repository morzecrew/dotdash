import {cn} from '@morze/ui'
import {ChevronDown, ChevronUp, CircleHelp, CircleX, Info, TriangleAlert, type LucideIcon} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

export type IssueTone = 'bad' | 'warn' | 'unknown' | 'info'

const ICON: Record<IssueTone, LucideIcon> = {bad: CircleX, warn: TriangleAlert, unknown: CircleHelp, info: Info}

type Props = {
    tone: IssueTone
    /** The icon's name, read out: "Failing", "Warning, dismissed". */
    toneLabel: string
    title: ReactNode
    /** 12 muted beside the title: its area and age. */
    meta?: ReactNode
    /** What it found, 13 dim. One line while a fix is folded away (opening it shows it whole); wrapped otherwise. */
    evidence?: ReactNode
    /** Under the evidence: machine tags (MachineTag), a muted line. */
    links?: ReactNode
    /** How to fix: a toggle at the end of the links opens it inline, in a wash. */
    fix?: ReactNode
    /** At the row's end: a ghost button or a menu, or a muted word in its place. */
    actions?: ReactNode
    /** Set aside: the icon muted, no colour. */
    muted?: boolean
    /** The title's heading level: 2 on a page of issues, 3 under a card's title. */
    level?: 2 | 3
}

/**
 * One issue as a quiet row: the severity icon, the title with its meta, one line of what was found, the machines it
 * names and how to fix it, and its action at the end. In a `<ul className='k-rows'>`, worst first.
 */
export function IssueRow({tone, toneLabel, title, meta, evidence, links, fix, actions, muted, level = 2}: Props) {
    const [open, setOpen] = useState(false)
    const Icon = ICON[tone]
    const Title = level === 2 ? 'h2' : 'h3'
    const Chevron = open ? ChevronUp : ChevronDown
    return (
        <li className={cn('k-issue', !muted && tone !== 'unknown' && `k-issue--${tone}`, open && 'is-open')}>
            <span
                className='k-issue__icon'
                role='img'
                aria-label={toneLabel}
            >
                <Icon className='k-icon' />
            </span>
            <div className='k-issue__main'>
                <div className='k-issue__head'>
                    <Title className='k-issue__title'>{title}</Title>
                    {meta && <span className='k-issue__meta'>{meta}</span>}
                </div>
                {evidence && <p className={cn('k-issue__evidence', fix && 'k-issue__evidence--line')}>{evidence}</p>}
                {(links || fix) && (
                    <div className='k-issue__links'>
                        {links}
                        {fix && (
                            <button
                                type='button'
                                className={cn('k-toggle', !links && 'k-toggle--lead')}
                                aria-expanded={open}
                                onClick={() => setOpen((v) => !v)}
                            >
                                {en.kit.howToFix}
                                <Chevron className='k-icon' />
                            </button>
                        )}
                    </div>
                )}
            </div>
            {actions && <div className='k-issue__actions'>{actions}</div>}
            {fix && open && <div className='k-issue__fix'>{fix}</div>}
        </li>
    )
}
