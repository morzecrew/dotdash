import {TriangleAlert} from 'lucide-react'

import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

import {Button} from './Button'
import {EmptyState} from './EmptyState'

type Props = {title?: string; error?: unknown; onRetry?: () => void}

/** A page that could not load, and what was wrong. */
export function Problem({title, error, onRetry}: Props) {
    return (
        <EmptyState
            icon={TriangleAlert}
            title={title ?? en.errors.generic}
            className='min-h-[50dvh] justify-center'
            actions={onRetry && <Button onClick={onRetry}>{en.errors.retry}</Button>}
        >
            {error !== undefined && errorText(error)}
        </EmptyState>
    )
}
