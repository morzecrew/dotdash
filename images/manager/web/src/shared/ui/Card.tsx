import {cn} from '@morze/ui'
import {createLink} from '@tanstack/react-router'
import {ChevronRight, type LucideIcon} from 'lucide-react'
import {useId, type ComponentProps, type ReactNode} from 'react'

type HeadProps = {
    title: ReactNode
    /** One line beside the title: a count, a summary ("2 · median 18 ms", "All 16 through"). */
    meta?: ReactNode
    /** At the head's end: a quiet button or a menu. */
    actions?: ReactNode
    id?: string
}

function Head({title, meta, actions, id}: HeadProps) {
    return (
        <>
            <h2
                id={id}
                className='k-section-title'
            >
                {title}
            </h2>
            {meta && <span className='k-section__meta'>{meta}</span>}
            {actions && <div className='k-section__actions'>{actions}</div>}
        </>
    )
}

/** A card's head: the title, its one summary line, and its actions. */
export function CardHeader(props: HeadProps) {
    return (
        <div className='k-card__head'>
            <Head {...props} />
        </div>
    )
}

/** A section's title on the page, between cards: title, meta, actions. */
export function SectionHeader(props: HeadProps) {
    return (
        <div className='k-section'>
            <Head {...props} />
        </div>
    )
}

type CardProps = Omit<ComponentProps<'section'>, 'title'> &
    Partial<HeadProps> & {
        /** A footer line under a divider. */
        foot?: ReactNode
    }

/**
 * The one container level: rows, dividers and spacing inside, never another card. Given a title it draws its head and
 * is a region named by it.
 */
export function Card({title, meta, actions, foot, className, children, ...props}: CardProps) {
    const id = useId()
    return (
        <section
            aria-labelledby={title ? id : undefined}
            className={cn('k-card', className)}
            {...props}
        >
            {title && (
                <CardHeader
                    id={id}
                    title={title}
                    meta={meta}
                    actions={actions}
                />
            )}
            {children}
            {foot && <div className='k-card__foot'>{foot}</div>}
        </section>
    )
}

/** A card's padded content, for what is not rows: a key-value list, a chain, a chart. */
export function CardBody({className, ...props}: ComponentProps<'div'>) {
    return (
        <div
            className={cn('k-card__body', className)}
            {...props}
        />
    )
}

/** Rows with dividers; `bare` drops their side padding, for rows outside a card. */
export function RowList({bare, className, ...props}: ComponentProps<'div'> & {bare?: boolean}) {
    return (
        <div
            className={cn('k-rows', bare && 'k-rows--bare', className)}
            {...props}
        />
    )
}

type RowParts = {
    /** The muted icon at the row's start. */
    icon?: LucideIcon
    title: ReactNode
    /** The line under the title. */
    meta?: ReactNode
    /** At the row's end: a figure, a status, a tag. */
    end?: ReactNode
    /** The line under the end, level with the meta: what the end's figure is of ("over 24 h"). */
    endMeta?: ReactNode
}

function parts({icon: Icon, title, meta, end, endMeta}: RowParts, chevron: boolean) {
    return (
        <>
            {Icon && (
                <span className='k-row__lead'>
                    <Icon className='k-icon' />
                </span>
            )}
            <span className='k-row__main'>
                <span className='k-row__title'>{title}</span>
                {meta && <span className='k-row__meta'>{meta}</span>}
            </span>
            {(end || chevron) && (
                <span className='k-row__end'>
                    {endMeta ? (
                        <span className='k-row__aside'>
                            {end}
                            <span className='k-row__meta'>{endMeta}</span>
                        </span>
                    ) : (
                        end
                    )}
                    {chevron && <ChevronRight className='k-icon k-icon--sm' />}
                </span>
            )}
        </>
    )
}

/** One row of a RowList, 48 px: icon, title over its meta, and what sits at its end. */
export function Row({className, ...props}: RowParts & {className?: string}) {
    return <div className={cn('k-row', className)}>{parts(props, false)}</div>
}

function RowAnchor({
    icon,
    title,
    meta,
    end,
    endMeta,
    className,
    ...props
}: RowParts & Omit<ComponentProps<'a'>, 'title'>) {
    return (
        <a
            className={cn('k-row k-row--link', className)}
            {...props}
        >
            {parts({icon, title, meta, end, endMeta}, true)}
        </a>
    )
}

/** A Row that goes somewhere, with a chevron at its end: `<RowLink to='/machines/$name' params={{name}} … />`. */
export const RowLink = createLink(RowAnchor)

/** A Row that opens a dialog, with a chevron at its end, as a RowLink looks. */
export function RowButton({
    icon,
    title,
    meta,
    end,
    endMeta,
    className,
    ...props
}: RowParts & Omit<ComponentProps<'button'>, 'title'>) {
    return (
        <button
            type='button'
            className={cn('k-row k-row--link k-row--button', className)}
            {...props}
        >
            {parts({icon, title, meta, end, endMeta}, true)}
        </button>
    )
}
