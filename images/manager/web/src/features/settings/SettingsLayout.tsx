import {PageHeader} from '@morze/ui'
import {Link, Outlet} from '@tanstack/react-router'

import {en} from '@/shared/i18n/en'

const TABS = [
    {to: '/settings/network', label: en.settings.network},
    {to: '/settings/login', label: en.settings.login},
    {to: '/settings/backups', label: en.settings.backups},
    {to: '/settings/alerts', label: en.settings.alerts},
] as const

/** Settings, a tab each, each tab its own address: Apply links straight to the recovery kit. */
export function SettingsLayout() {
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={en.settings.title}
            />
            <nav
                aria-label={en.settings.title}
                className='flex gap-1 border-b border-(--mz-border)'
            >
                {TABS.map((tab) => (
                    <Link
                        key={tab.to}
                        to={tab.to}
                        className='-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-(--mz-text-dim) hover:text-(--mz-text) aria-[current=page]:border-(--mz-primary) aria-[current=page]:font-medium aria-[current=page]:text-(--mz-text)'
                    >
                        {tab.label}
                    </Link>
                ))}
            </nav>
            <Outlet />
        </div>
    )
}
