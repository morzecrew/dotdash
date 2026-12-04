import {cn} from '@morze/ui'
import {CircleHelp, CircleX} from 'lucide-react'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

import {Hint} from './Tip'

type Props = {
    label: ReactNode
    /** The control's id: the label is its <label>, so a click on it reaches the control and it is named by it. */
    htmlFor?: string
    /** An ⓘ after the label, its words in a tooltip on hover and focus. */
    info?: ReactNode
    /** Under the label in a row ("Was: each server’s own", "On · six-digit codes"); under the control when stacked. */
    line?: ReactNode
    /** Changed and not saved yet: a violet dot after the label. */
    changed?: boolean
    /** Why the value is refused, under it. */
    error?: ReactNode
    /** A settings row: label and line on the left, the control at the end. Without, stacked, as in a dialog. */
    row?: boolean
    className?: string
    /** The control, or a few: a switch, a field, "Kept" and its Replace. */
    children: ReactNode
}

/**
 * A setting and its control. In a row (a settings page): label, ⓘ and line on the left, the control at the end.
 * Stacked (a dialog): label over the control, a hint or an error under it.
 */
export function FormField({label, htmlFor, info, line, changed, error, row, className, children}: Props) {
    const name = (
        <>
            {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
            {info && (
                <Hint content={info}>
                    <button
                        type='button'
                        className='k-info'
                        aria-label={en.kit.about(typeof label === 'string' ? label : '')}
                    >
                        <CircleHelp className='k-icon' />
                    </button>
                </Hint>
            )}
            {changed && (
                <span
                    className='k-field-row__mark'
                    role='img'
                    aria-label={en.kit.changed}
                />
            )}
        </>
    )
    const why = error && (
        <span className='k-error'>
            <CircleX className='k-icon' />
            {error}
        </span>
    )
    if (row)
        return (
            <div className={cn('k-field-row k-field-row--end', className)}>
                <div className='k-field-row__text'>
                    <span className='k-field-row__label'>{name}</span>
                    {line && <span className='k-field-row__line'>{line}</span>}
                    {why}
                </div>
                <div className='k-field-row__ctl'>{children}</div>
            </div>
        )
    return (
        <div className={cn('k-field', error && 'is-invalid', className)}>
            <span className='k-label'>{name}</span>
            {children}
            {why ?? (line && <span className='k-hint'>{line}</span>)}
        </div>
    )
}
