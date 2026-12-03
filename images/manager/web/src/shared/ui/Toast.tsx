import {
    cn,
    dismiss,
    toast as raise,
    Toast,
    ToastAction,
    ToastClose,
    ToastDescription,
    ToastProvider,
    ToastTitle,
    ToastViewport,
    useToast,
    type ToastHandle,
    type ToastOptions,
} from '@morze/ui'
import {Check, CircleX, TriangleAlert, Undo2, type LucideIcon} from 'lucide-react'

import {en} from '@/shared/i18n/en'

type KitToast = ToastOptions & {
    /** At the start, muted: what happened (a pencil for a rename, a check for a copy). success, warning and danger bring their own. */
    icon?: LucideIcon
}

const TONE_ICON: Partial<Record<NonNullable<ToastOptions['tone']>, LucideIcon>> = {
    success: Check,
    warning: TriangleAlert,
    danger: CircleX,
}

/** @morze/ui's toast queue, with the kit's icon: `toast({title, description, icon, action: <ToastUndo … />})`. */
export const toast = (options: KitToast): ToastHandle => raise(options)

/** A toast's Undo: it puts back what the toast reports, at once. */
export function ToastUndo({onUndo}: {onUndo: () => void}) {
    return (
        <ToastAction
            altText={en.kit.undo}
            asChild
        >
            <button
                type='button'
                className='k-btn k-btn--ghost k-btn--sm k-toast__undo'
                onClick={onUndo}
            >
                <Undo2 className='k-icon k-icon--sm' />
                {en.kit.undo}
            </button>
        </ToastAction>
    )
}

const SHORT = 5_000
/** Long enough to reach an Undo. */
const WITH_ACTION = 8_000

/** The toasts, bottom right, in the kit: icon, title over its line, the action, and a timer line while there is one. */
export function Toaster() {
    const {toasts} = useToast()
    return (
        <ToastProvider swipeDirection='right'>
            {(toasts as (KitToast & {id: string})[]).map(
                ({id, title, description, tone, icon, action, duration, onOpenChange}) => {
                    const Icon = icon ?? (tone ? TONE_ICON[tone] : undefined)
                    const lasts = duration ?? (action ? WITH_ACTION : SHORT)
                    return (
                        <Toast
                            key={id}
                            duration={lasts === Infinity ? 864e5 : lasts}
                            onOpenChange={(open) => {
                                onOpenChange?.(open)
                                if (!open) dismiss(id)
                            }}
                            className={cn(
                                'k-toast',
                                tone === 'warning' && 'k-toast--warn',
                                tone === 'danger' && 'k-toast--bad',
                            )}
                        >
                            {Icon && <Icon className='k-icon' />}
                            <div className='k-toast__body'>
                                {title && <ToastTitle className='k-toast__title'>{title}</ToastTitle>}
                                {description && (
                                    <ToastDescription className='k-toast__desc'>{description}</ToastDescription>
                                )}
                            </div>
                            {action}
                            {(action || tone === 'danger') && (
                                <ToastClose
                                    className='k-btn k-btn--ghost k-btn--sm k-btn--icon'
                                    label={en.kit.close}
                                />
                            )}
                            {action && lasts !== Infinity && (
                                <span
                                    className='k-toast__timer'
                                    style={{animationDuration: `${lasts}ms`}}
                                />
                            )}
                        </Toast>
                    )
                },
            )}
            <ToastViewport className='mz-toast-viewport--bottom-right' />
        </ToastProvider>
    )
}
