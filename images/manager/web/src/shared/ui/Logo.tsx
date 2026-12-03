import {en} from '@/shared/i18n/en'

/** The mark, a dot and a dash, and the wordmark beside it, with the service's release when it is known. */
export function Logo({version}: {version?: string}) {
    return (
        <span className='k-brand'>
            <span className='k-brand__mark' />
            {en.product}
            {version && <span className='k-brand__ver'>{version}</span>}
        </span>
    )
}
