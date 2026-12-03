import {cn} from '@morze/ui'
import type {KeyboardEvent, ReactNode} from 'react'

export type TabItem<T extends string> = {
    value: T
    label: ReactNode
    /** A count after the label; amber with `warn`. */
    count?: number
    warn?: boolean
    /** Side tabs: a dot for a tab with changes. */
    mark?: boolean
}

type Props<T extends string> = {
    value: T
    onChange: (value: T) => void
    tabs: TabItem<T>[]
    /** Side tabs, in a dialog with many fields: a 2 px indicator at the left, unboxed. */
    vertical?: boolean
    'aria-label'?: string
    className?: string
}

const KEYS: Record<string, number> = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}

/**
 * Tabs with the light indicator: text colour and a 2 px violet line, no filled block. The tab list alone, selected as
 * focus moves with the arrows; the caller draws the panel.
 */
export function Tabs<T extends string>({value, onChange, tabs, vertical, className, ...props}: Props<T>) {
    const keys = (e: KeyboardEvent<HTMLDivElement>) => {
        const at = tabs.findIndex((t) => t.value === value)
        const step = KEYS[e.key]
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step ? at + step : null
        const to = next == null ? null : (next + tabs.length) % tabs.length
        const tab = to == null ? undefined : tabs[to]
        if (to == null || !tab) return
        e.preventDefault()
        onChange(tab.value)
        ;(e.currentTarget.children[to] as HTMLElement | undefined)?.focus()
    }
    return (
        <div
            role='tablist'
            aria-label={props['aria-label']}
            aria-orientation={vertical ? 'vertical' : undefined}
            className={cn(vertical ? 'k-vtabs' : 'k-tabs', className)}
            onKeyDown={keys}
        >
            {tabs.map((t) => (
                <button
                    key={t.value}
                    type='button'
                    role='tab'
                    aria-selected={t.value === value}
                    tabIndex={t.value === value ? 0 : -1}
                    className={vertical ? 'k-vtab' : 'k-tab'}
                    onClick={() => onChange(t.value)}
                >
                    {t.label}
                    {t.count != null && (
                        <span className={cn('k-tab__count', t.warn && 'k-tab__count--warn')}>{t.count}</span>
                    )}
                    {t.mark && <span className='k-vtab__mark' />}
                </button>
            ))}
        </div>
    )
}
