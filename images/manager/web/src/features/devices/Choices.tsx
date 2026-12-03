import {Checkbox, RadioGroup, RadioGroupItem} from '@morze/ui'
import {useId, type ReactNode} from 'react'

/** A row, the whole of it a hit area, tinted while its control is checked. */
const ROW =
    'flex cursor-pointer items-start gap-3 px-3.5 py-2.5 transition-colors hover:bg-(--mz-row-hover) has-[[data-state=checked]]:bg-(--mz-primary)/8'

const LIST = 'flex flex-col divide-y divide-(--mz-border) overflow-hidden rounded-xl border border-(--mz-border)'

/** The label names the control, the hint describes it: a name stays short for a screen reader, and for a test. */
function Text({id, label, hint}: {id: string; label: ReactNode; hint?: ReactNode}) {
    return (
        <span className='flex min-w-0 flex-col gap-0.5'>
            <span
                id={`${id}-label`}
                className='text-sm leading-5 font-medium break-words'
            >
                {label}
            </span>
            {hint && (
                <span
                    id={`${id}-hint`}
                    className='text-xs text-(--mz-text-dim)'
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
            className={LIST}
        >
            {children}
        </div>
    )
}

type CheckProps = {checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; hint?: ReactNode}

export function CheckChoice({checked, onChange, label, hint}: CheckProps) {
    const id = useId()
    return (
        <label
            htmlFor={id}
            className={ROW}
        >
            <Checkbox
                {...named(id, hint)}
                className='mt-0.5'
                checked={checked}
                onCheckedChange={(on) => onChange(on === true)}
            />
            <Text
                id={id}
                label={label}
                hint={hint}
            />
        </label>
    )
}

type Option = {value: string; label: ReactNode; hint?: ReactNode}

/** One of a few, each a row with its hint: a server group, say. */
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
        <RadioGroup
            aria-label={label}
            value={value}
            onValueChange={onChange}
            className={`${LIST} gap-0`}
        >
            {options.map((o) => (
                <label
                    key={o.value}
                    htmlFor={`${id}-${o.value}`}
                    className={ROW}
                >
                    <RadioGroupItem
                        {...named(`${id}-${o.value}`, o.hint)}
                        value={o.value}
                        className='mt-0.5'
                    />
                    <Text
                        id={`${id}-${o.value}`}
                        label={o.label}
                        hint={o.hint}
                    />
                </label>
            ))}
        </RadioGroup>
    )
}
