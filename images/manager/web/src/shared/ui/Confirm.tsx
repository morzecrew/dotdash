import type {Tone} from '@morze/ui'
import {Trash2} from 'lucide-react'
import type {ReactNode} from 'react'

import {Button} from './Button'
import {ConfirmDialog} from './Dialog'

// Legacy: the 0.26 Confirm on the kit's ConfirmDialog, so the pages not yet redone keep compiling. Page agents use
// Dialog.tsx's ConfirmDialog and delete this file with its last import.

type Props = {
    title: string
    description: ReactNode
    /** The confirming button's label, and the trigger's unless one is given. */
    action: string
    onConfirm: () => void
    trigger?: ReactNode
    tone?: Tone
}

/** @deprecated Dialog.tsx's ConfirmDialog. */
export function Confirm({title, description, action, onConfirm, trigger, tone = 'danger'}: Props) {
    return (
        <ConfirmDialog
            title={title}
            description={description}
            confirm={action}
            danger={tone === 'danger'}
            onConfirm={onConfirm}
            trigger={
                trigger ?? (
                    <Button
                        variant='danger'
                        size='sm'
                    >
                        <Trash2 className='k-icon k-icon--sm' />
                        {action}
                    </Button>
                )
            }
        />
    )
}
