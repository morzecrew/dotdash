import {en} from '@/shared/i18n/en'

/** The mark, a dot and a dash, and the wordmark beside it, with the service's release when it is known. */
export function Logo({version}: {version?: string}) {
    return (
        <span className='flex items-center gap-2.5'>
            <svg
                viewBox='0 0 32 32'
                className='size-8 shrink-0'
                aria-hidden
            >
                <rect
                    width='32'
                    height='32'
                    rx='9'
                    fill='var(--mz-primary)'
                />
                <circle
                    cx='10'
                    cy='16'
                    r='3.5'
                    fill='var(--mz-primary-fg)'
                />
                <rect
                    x='16'
                    y='13'
                    width='10'
                    height='6'
                    rx='3'
                    fill='var(--mz-primary-fg)'
                />
            </svg>
            <span className='mz-sidebar-hide-collapsed flex flex-col leading-none'>
                <span className='text-[15px] font-semibold tracking-tight'>{en.product}</span>
                <span className='text-xs text-(--mz-text-dim)'>
                    {en.productSub}
                    {version && <span className='font-mono'> · v{version}</span>}
                </span>
            </span>
        </span>
    )
}
