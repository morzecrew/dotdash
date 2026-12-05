import {cn, DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {Check, ChevronDown, type LucideIcon} from 'lucide-react'
import type {ReactNode} from 'react'

import {MenuContent, MenuItem, MenuSeparator} from './Menu'

/** One choice: a count after it, or why it can't be picked (disabled) in its place. */
export type PickerOption = {value: string; count?: number; disabled?: boolean; hint?: string}

type Common = {
    options: PickerOption[]
    /** What it picks ("As read by", "Server group"): the trigger's name, with what is picked after it. */
    'aria-label': string
    /** In front of the trigger's words: Eye for a canary. */
    icon?: LucideIcon
    className?: string
}

/** A select-like trigger opening the kit's menu. Not modal: it opens no dialog, and a click outside just closes it. */
function Frame({
    label,
    text,
    icon: Icon,
    className,
    children,
}: {
    label: string
    text: string
    icon?: LucideIcon
    className?: string
    children: ReactNode
}) {
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <button
                    type='button'
                    className={cn('k-picker', className)}
                    aria-label={`${label}: ${text}`}
                >
                    {Icon && <Icon className='k-icon k-icon--sm' />}
                    <span className='k-picker__text'>{text}</span>
                    <ChevronDown className='k-icon k-icon--sm k-picker__chev' />
                </button>
            </DropdownMenuTrigger>
            <MenuContent
                align='start'
                className='k-picker__menu'
            >
                {children}
            </MenuContent>
        </DropdownMenu>
    )
}

/** A menu item with a check while it is on: `role` says whether it is one of many or one of some. */
export function CheckItem({
    role = 'menuitemcheckbox',
    checked,
    onSelect,
    keepOpen,
    disabled,
    hint,
    children,
}: {
    role?: 'menuitemcheckbox' | 'menuitemradio'
    checked: boolean
    onSelect: () => void
    /** A toggle among some: the menu stays open for the next. */
    keepOpen?: boolean
    disabled?: boolean
    hint?: ReactNode
    children: ReactNode
}) {
    return (
        <MenuItem
            role={role}
            aria-checked={checked}
            disabled={disabled}
            hint={hint}
            onSelect={(e) => {
                if (keepOpen) e.preventDefault()
                onSelect()
            }}
        >
            {checked ? <Check className='k-icon k-menu__check' /> : <span className='w-4' />}
            {children}
        </MenuItem>
    )
}

/** One of many, as a dropdown: a canary to read by, however many there are. */
export function Picker({
    value,
    onChange,
    options,
    ...props
}: Common & {value: string; onChange: (value: string) => void; placeholder?: string}) {
    return (
        <Frame
            label={props['aria-label']}
            text={value || props.placeholder || ''}
            icon={props.icon}
            className={props.className}
        >
            {options.map((o) => (
                <CheckItem
                    key={o.value}
                    role='menuitemradio'
                    checked={o.value === value}
                    disabled={o.disabled}
                    hint={o.hint ?? o.count}
                    onSelect={() => onChange(o.value)}
                >
                    {o.value}
                </CheckItem>
            ))}
        </Frame>
    )
}

/**
 * Some of many, every one chosen until told otherwise: groups to show. The trigger reads `all` while each is chosen,
 * else the chosen names. One stays chosen: the last can't be unticked.
 */
export function MultiPicker({
    value,
    onChange,
    options,
    all,
    ...props
}: Common & {value: string[]; onChange: (value: string[]) => void; all: string}) {
    const chosen = options.filter((o) => value.includes(o.value)).map((o) => o.value)
    const every = chosen.length === options.length
    return (
        <Frame
            label={props['aria-label']}
            text={every ? all : chosen.join(', ')}
            icon={props.icon}
            className={props.className}
        >
            <CheckItem
                checked={every}
                keepOpen
                hint={options.reduce((n, o) => n + (o.count ?? 0), 0) || undefined}
                onSelect={() => onChange(options.map((o) => o.value))}
            >
                {all}
            </CheckItem>
            <MenuSeparator />
            {options.map((o) => {
                const on = chosen.includes(o.value)
                return (
                    <CheckItem
                        key={o.value}
                        checked={on}
                        keepOpen
                        disabled={on && chosen.length === 1}
                        hint={o.count}
                        onSelect={() => onChange(on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value])}
                    >
                        {o.value}
                    </CheckItem>
                )
            })}
        </Frame>
    )
}
