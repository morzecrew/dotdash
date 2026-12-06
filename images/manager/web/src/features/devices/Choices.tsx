import {useId, type ReactNode} from 'react'
import './devices.css'

/** The label names the control, the hint describes it: a name stays short for a screen reader, and for a test. */
function Text({id, label, hint}: {id: string; label: ReactNode; hint?: ReactNode}) {
    return (
        <span className='k-choice__text'>
            <span
                id={`${id}-label`}
                className='k-choice__label'
            >
                {label}
            </span>
            {hint && (
                <span
                    id={`${id}-hint`}
                    className='k-choice__hint'
                >
                    {hint}
                </span>
            )}
        </span>
    )
}

const named = (id: string, hint?: ReactNode) => ({
    id,
    'aria-labelledby': `${id}-label`,
    'aria-describedby': hint ? `${id}-hint` : undefined,
})

/** Choices picked with a checkbox each, one per row: what the pickers here offer in place of a typed list. */
export function CheckList({label, children}: {label: string; children: ReactNode}) {
    return (
        <div
            role='group'
            aria-label={label}
            className='k-choices'
        >
            {children}
        </div>
    )
}

type CheckProps = {checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; hint?: ReactNode}

export function CheckChoice({checked, onChange, label, hint}: CheckProps) {
    const id = useId()
    return (
        <label className='k-choice'>
            <input
                type='checkbox'
                className='k-check'
                {...named(id, hint)}
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
            />
            <Text
                id={id}
                label={label}
                hint={hint}
            />
        </label>
    )
}

export type Option = {value: string; label: ReactNode; hint?: ReactNode; end?: ReactNode; disabled?: boolean}

/** One of a few, each a row with its hint: a server group, say; `end` sits at the row's end, outside its hit area. */
export function RadioList({
    label,
    value,
    onChange,
    options,
}: {
    label: string
    value: string
    onChange: (value: string) => void
    options: Option[]
}) {
    const id = useId()
    return (
        <div
            role='radiogroup'
            aria-label={label}
            className='k-choices'
        >
            {options.map((o) => {
                const input = (
                    <>
                        <input
                            type='radio'
                            className='k-radio'
                            name={id}
                            {...named(`${id}-${o.value}`, o.hint)}
                            checked={o.value === value}
                            disabled={o.disabled}
                            onChange={() => onChange(o.value)}
                        />
                        <Text
                            id={`${id}-${o.value}`}
                            label={o.label}
                            hint={o.hint}
                        />
                    </>
                )
                return o.end ? (
                    <div
                        key={o.value}
                        className='k-choice'
                    >
                        <label className='k-choice__hit'>{input}</label>
                        <span className='k-choice__end'>{o.end}</span>
                    </div>
                ) : (
                    <label
                        key={o.value}
                        className='k-choice'
                    >
                        {input}
                    </label>
                )
            })}
        </div>
    )
}
