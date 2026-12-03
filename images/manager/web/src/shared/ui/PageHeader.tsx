import type {LucideIcon} from 'lucide-react'
import type {ReactNode} from 'react'

type Props = {
    /** The kind's icon in its tile: a machine's kind, a section's own. */
    icon?: LucideIcon
    /** The h1; a Tag may follow the name ("north <Tag>Relay</Tag>"). */
    title: ReactNode
    /** One status sentence under the title, parts joined by `<span className='k-sep'>·</span>`. */
    status?: ReactNode
    actions?: ReactNode
}

/** A page's head: icon, title, one status sentence, and its actions at the end. */
export function PageHeader({icon: Icon, title, status, actions}: Props) {
    return (
        <div className='k-page-header'>
            {Icon && (
                <span className='k-kind'>
                    <Icon className='k-icon' />
                </span>
            )}
            <div className='k-page-header__body'>
                <h1 className='k-page-header__title'>{title}</h1>
                {status && <p className='k-page-header__status'>{status}</p>}
            </div>
            {actions && <div className='k-page-header__actions'>{actions}</div>}
        </div>
    )
}
