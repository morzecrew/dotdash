import {Button, Empty, EmptyActions, EmptyDescription, EmptyMedia, EmptyTitle} from '@morze/ui'
import {TriangleAlert} from 'lucide-react'

import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'

type Props = {title?: string; error?: unknown; onRetry?: () => void}

/** A page that could not load, and what was wrong. */
export function Problem({title, error, onRetry}: Props) {
    return (
        <Empty className='min-h-[50dvh]'>
            <EmptyMedia>
                <TriangleAlert />
            </EmptyMedia>
            <EmptyTitle>{title ?? en.errors.generic}</EmptyTitle>
            {error !== undefined && <EmptyDescription>{errorText(error)}</EmptyDescription>}
            {onRetry && (
                <EmptyActions>
                    <Button
                        variant='secondary'
                        onClick={onRetry}
                    >
                        {en.errors.retry}
                    </Button>
                </EmptyActions>
            )}
        </Empty>
    )
}
