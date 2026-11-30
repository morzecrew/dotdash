import {Button, Field, FieldHint, Label, Textarea} from '@morze/ui'
import {useId} from 'react'

type Props = {
    label: string
    hint: string
    /** Whether one is kept already: write-only, so the field starts empty either way. */
    kept?: boolean
    keptHint?: string
    value: string
    onChange: (value: string) => void
    /** Drops the kept one; shown only while one is kept. */
    onDrop?: () => void
    dropLabel?: string
}

/** A credential document for the bucket: pasted in, never shown back. */
export function CredentialField({label, hint, kept, keptHint, value, onChange, onDrop, dropLabel}: Props) {
    const id = useId()
    return (
        <Field>
            <Label htmlFor={id}>{label}</Label>
            <Textarea
                id={id}
                className='font-mono text-xs'
                rows={3}
                value={value}
                autoComplete='off'
                spellCheck={false}
                onChange={(e) => onChange(e.target.value)}
            />
            <FieldHint className='flex flex-wrap items-center gap-2'>
                {kept && keptHint ? keptHint : hint}
                {kept && onDrop && (
                    <Button
                        type='button'
                        variant='link'
                        size='xs'
                        onClick={onDrop}
                    >
                        {dropLabel}
                    </Button>
                )}
            </FieldHint>
        </Field>
    )
}
