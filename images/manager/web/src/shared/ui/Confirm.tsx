import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
    Button,
    type Tone,
} from '@morze/ui'
import {Trash2} from 'lucide-react'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

type Props = {
    title: string
    description: ReactNode
    /** The confirming button's label, and the trigger's unless one is given. */
    action: string
    onConfirm: () => void
    trigger?: ReactNode
    tone?: Tone
}

/** An action asked once more before it runs: by default a removal, behind a small danger button. */
export function Confirm({title, description, action, onConfirm, trigger, tone = 'danger'}: Props) {
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                {trigger ?? (
                    <Button
                        variant='ghost'
                        size='sm'
                        tone='danger'
                    >
                        <Trash2 />
                        {action}
                    </Button>
                )}
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{en.common.cancel}</AlertDialogCancel>
                    <AlertDialogAction
                        tone={tone}
                        onClick={onConfirm}
                    >
                        {action}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
