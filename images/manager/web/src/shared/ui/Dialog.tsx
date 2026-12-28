import {cn, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger} from '@morze/ui'
import {Info, X, type LucideIcon} from 'lucide-react'
import type {SubmitEvent, ReactNode} from 'react'

import {en} from '@/shared/i18n/en'

import {Button} from './Button'
import {Tabs, type TabItem} from './Tabs'

type Open = {
    open?: boolean
    onOpenChange?: (open: boolean) => void
    /** Opens it: a button, as the child of a Radix trigger. */
    trigger?: ReactNode
}

type FrameProps<T extends string> = Open & {
    /** sm 384 (a rename), md 512 (a short form), lg 704 (side tabs, a wide list). Height follows the content. */
    size?: 'sm' | 'md' | 'lg'
    title: ReactNode
    description?: ReactNode
    children: ReactNode
    /** The buttons at the foot, Cancel then the primary. */
    footer?: ReactNode
    /** The foot's muted line at its start: "Goes to the draft until Publish". */
    note?: ReactNode
    /** The note's icon, Info by default: a file's for a download's name and size. */
    noteIcon?: LucideIcon
    /** Makes body and foot one form: Enter submits it. */
    onSubmit?: (e: SubmitEvent<HTMLFormElement>) => void
    /** Side tabs, for a kind with many fields: the body shows the tab the caller picks. */
    tabs?: {items: TabItem<T>[]; value: T; onChange: (value: T) => void}
    className?: string
}

/**
 * A modal sized to its content, on @morze/ui's Dialog (its focus trap, Escape, portal): head with title and close,
 * the body, the foot. Side tabs only where a kind has many fields.
 */
export function DialogFrame<T extends string>({
    open,
    onOpenChange,
    trigger,
    size = 'md',
    title,
    description,
    children,
    footer,
    note,
    noteIcon: NoteIcon = Info,
    onSubmit,
    tabs,
    className,
}: FrameProps<T>) {
    const body = tabs ? (
        <div className='k-dialog__split'>
            <div className='k-dialog__side'>
                <Tabs
                    vertical
                    tabs={tabs.items}
                    value={tabs.value}
                    onChange={tabs.onChange}
                />
            </div>
            <div className='k-dialog__body'>{children}</div>
        </div>
    ) : (
        <div className='k-dialog__body'>{children}</div>
    )
    const foot = (footer || note) && (
        <div className='k-dialog__foot'>
            {note && (
                <span className='k-dialog__note'>
                    <NoteIcon className='k-icon k-icon--sm' />
                    {note}
                </span>
            )}
            {footer}
        </div>
    )
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
        >
            {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                showCloseButton={false}
                className={cn('k-dialog', `k-dialog--${size}`, className)}
                {...(description ? {} : {'aria-describedby': undefined})}
            >
                <div className='k-dialog__head'>
                    <div className='k-dialog__titles'>
                        <DialogTitle className='k-dialog__title'>{title}</DialogTitle>
                        {description && <DialogDescription className='k-dialog__desc'>{description}</DialogDescription>}
                    </div>
                    <DialogClose asChild>
                        <Button
                            variant='ghost'
                            icon
                            aria-label={en.kit.close}
                        >
                            <X className='k-icon' />
                        </Button>
                    </DialogClose>
                </div>
                {onSubmit ? (
                    <form
                        className='contents'
                        onSubmit={onSubmit}
                    >
                        {body}
                        {foot}
                    </form>
                ) : (
                    <>
                        {body}
                        {foot}
                    </>
                )}
            </DialogContent>
        </Dialog>
    )
}

type ConfirmProps = Open & {
    title: ReactNode
    description: ReactNode
    /** The confirming button's words: say what happens ("Lock", "Revoke phone"), not "OK". */
    confirm: ReactNode
    icon?: LucideIcon
    /** A removal: the confirming button in red. */
    danger?: boolean
    onConfirm: () => void
    /** sm by default; md when it lists what happens (Publish's machines). */
    size?: 'sm' | 'md'
    /** Under the description: the names it acts on, what follows. */
    children?: ReactNode
    /** The foot's muted line at its start, its icon included: "Asks you to confirm it is you". */
    note?: ReactNode
}

/**
 * An action asked once more before it runs, sm, as an alert dialog: what happens, Cancel, and the action. A click
 * outside does not dismiss it; Escape and Cancel do.
 */
export function ConfirmDialog({
    open,
    onOpenChange,
    trigger,
    title,
    description,
    confirm,
    icon: Icon,
    danger,
    onConfirm,
    size = 'sm',
    children,
    note,
}: ConfirmProps) {
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
        >
            {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                role='alertdialog'
                showCloseButton={false}
                className={cn('k-dialog', `k-dialog--${size}`)}
                onInteractOutside={(e) => e.preventDefault()}
            >
                <div className='k-dialog__head'>
                    <div className='k-dialog__titles'>
                        <DialogTitle className='k-dialog__title'>{title}</DialogTitle>
                        <DialogDescription className='k-dialog__desc'>{description}</DialogDescription>
                    </div>
                </div>
                {children && <div className='k-dialog__body'>{children}</div>}
                <div className={cn('k-dialog__foot', !children && 'mt-4')}>
                    {note && <span className='k-dialog__note'>{note}</span>}
                    <DialogClose asChild>
                        <Button
                            variant='ghost'
                            className={note ? undefined : 'ml-auto'}
                        >
                            {en.common.cancel}
                        </Button>
                    </DialogClose>
                    <DialogClose asChild>
                        <Button
                            variant={danger ? 'danger-solid' : 'primary'}
                            onClick={onConfirm}
                        >
                            {Icon && <Icon className='k-icon k-icon--sm' />}
                            {confirm}
                        </Button>
                    </DialogClose>
                </div>
            </DialogContent>
        </Dialog>
    )
}
