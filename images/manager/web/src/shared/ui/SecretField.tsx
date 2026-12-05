import {DropdownMenu, DropdownMenuTrigger} from '@morze/ui'
import {useMutation} from '@tanstack/react-query'
import {Ellipsis, Lock, Trash2} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

import {Button} from './Button'
import {DialogFrame} from './Dialog'
import {FormError} from './FormError'
import {FormField} from './FormField'
import {MenuContent, MenuItem} from './Menu'

const s = en.kit.secret

type Common = {
    label: string
    /** What it is and where it goes, under the label. */
    hint: ReactNode
    /** One is kept: "Set" and Change…; false: "Not set" and Set…; left out where the view can't know: Set… alone. */
    kept?: boolean
    /** Drops the kept one at once; offered only while one is kept. */
    onDrop?: () => void
    dropLabel?: string
    /** A document of a few lines, in a textarea; else one line, masked. */
    multiline?: boolean
    placeholder?: string
}

/**
 * Inside a dialog, where no second dialog can open: Set… unfolds the field under the row, and folding it back clears
 * what was typed. The dialog's own Save sends value.
 */
type InPlace = {value: string; onChange: (value: string) => void; onSave?: never}

/** On a page: Set… opens a modal holding the field, whose Save calls onSave; it closes once that resolves. */
type InModal = {onSave: (value: string) => Promise<unknown>; value?: never; onChange?: never}

/**
 * A write-only secret, never shown back and never an open field by default: its label and what it is, whether one is
 * set where the view knows, Set… or Change…, and dropping the kept one, as Settings' Passphrase row.
 */
export function SecretField(props: Common & (InPlace | InModal)) {
    const {label, hint, kept, onDrop, dropLabel, multiline, placeholder} = props
    const id = useId()
    const [open, setOpen] = useState(false)
    const inPlace = props.onSave === undefined
    const fold = () => {
        props.onChange?.('')
        setOpen(false)
    }
    const field = (value: string, onChange: (value: string) => void) => (
        <Secret
            id={id}
            label={label}
            multiline={multiline}
            placeholder={placeholder}
            value={value}
            onChange={onChange}
        />
    )
    const row = (
        <FormField
            row
            label={label}
            line={hint}
            htmlFor={inPlace && open ? id : undefined}
            changed={inPlace && !!props.value}
        >
            {kept != null && (
                <span className='st-kept'>
                    {kept && <Lock className='k-icon' />}
                    {kept ? s.set : s.notSet}
                </span>
            )}
            <Button
                variant='ghost'
                size='sm'
                aria-expanded={inPlace ? open : undefined}
                onClick={() => (inPlace && open ? fold() : setOpen(true))}
            >
                {inPlace && open ? (kept ? s.keep : s.leave) : kept ? s.change : s.setUp}
            </Button>
            {kept && onDrop && (
                <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant='ghost'
                            size='sm'
                            icon
                            aria-label={s.more(label)}
                        >
                            <Ellipsis className='k-icon k-icon--sm' />
                        </Button>
                    </DropdownMenuTrigger>
                    <MenuContent>
                        <MenuItem
                            icon={Trash2}
                            danger
                            onSelect={onDrop}
                        >
                            {dropLabel}
                        </MenuItem>
                    </MenuContent>
                </DropdownMenu>
            )}
        </FormField>
    )
    return (
        <div className='k-secret'>
            {row}
            {props.onSave === undefined && open && field(props.value, props.onChange)}
            {/* Mounted only while open, so closing it drops what was typed. */}
            {props.onSave && open && (
                <SecretDialog
                    label={label}
                    hint={hint}
                    kept={kept}
                    onSave={props.onSave}
                    field={field}
                    onClose={() => setOpen(false)}
                />
            )}
        </div>
    )
}

function SecretDialog({
    label,
    hint,
    kept,
    onSave,
    field,
    onClose,
}: Pick<Common, 'label' | 'hint' | 'kept'> & {
    onSave: (value: string) => Promise<unknown>
    field: (value: string, onChange: (value: string) => void) => ReactNode
    onClose: () => void
}) {
    const [value, setValue] = useState('')
    const save = useMutation({mutationFn: () => onSave(value), onSuccess: onClose})
    return (
        <DialogFrame
            open
            onOpenChange={(o) => !o && onClose()}
            title={kept ? s.changeTitle(label) : s.setTitle(label)}
            description={hint}
            onSubmit={(e) => {
                // Portalled, but its submit still bubbles to a page's own form through React's tree.
                e.preventDefault()
                e.stopPropagation()
                save.mutate()
            }}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={onClose}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        type='submit'
                        variant='primary'
                        disabled={!value.trim()}
                        loading={save.isPending}
                    >
                        {en.common.save}
                    </Button>
                </>
            }
        >
            <div className='k-fields'>
                {field(value, setValue)}
                <FormError error={save.error} />
            </div>
        </DialogFrame>
    )
}

function Secret({
    id,
    label,
    multiline,
    placeholder,
    value,
    onChange,
}: {
    id: string
    label: string
    multiline?: boolean
    placeholder?: string
    value: string
    onChange: (value: string) => void
}) {
    const common = {
        id,
        value,
        placeholder,
        autoFocus: true,
        autoComplete: 'off',
        spellCheck: false,
        'aria-label': label,
    }
    return multiline ? (
        <textarea
            {...common}
            className='st-textarea'
            rows={3}
            onChange={(e) => onChange(e.target.value)}
        />
    ) : (
        <input
            {...common}
            className='k-input font-mono text-[13px]'
            type='password'
            onChange={(e) => onChange(e.target.value)}
        />
    )
}
