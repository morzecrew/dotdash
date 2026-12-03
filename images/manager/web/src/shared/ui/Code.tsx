import {cn} from '@morze/ui'
import {Check, Copy} from 'lucide-react'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

import {toast} from './Toast'

type Props = {
    /** What is copied, and shown unless children say otherwise. */
    value: string
    children?: ReactNode
    /** A command in its well, its copy button always shown, in place of an inline address. */
    block?: boolean
    className?: string
}

/**
 * An address or a hostname, once a screen: mono, muted, truncated with the whole of it on hover, and a copy button that
 * shows on hover and focus.
 */
export function Code({value, children, block, className}: Props) {
    const copy = () =>
        void navigator.clipboard.writeText(value).then(() => toast({title: en.common.copied, icon: Check}))
    return (
        <span className={cn(block ? 'k-codeblock' : 'k-code', className)}>
            <span
                className='k-code__text'
                title={value}
            >
                {children ?? value}
            </span>
            <button
                type='button'
                className='k-code__copy'
                aria-label={en.kit.copyValue(value)}
                onClick={copy}
            >
                <Copy className='k-icon k-icon--sm' />
            </button>
        </span>
    )
}
