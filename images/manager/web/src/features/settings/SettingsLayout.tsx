import {PageHeader} from '@morze/ui'
import {useQuery} from '@tanstack/react-query'
import {Link, Outlet} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {staged} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'

const t = en.settings

const SECTIONS = [
    {to: '/settings/general', label: t.general},
    {to: '/settings/updates', label: t.updates},
    {to: '/settings/login', label: t.login},
    {to: '/settings/backups', label: t.backups},
    {to: '/settings/alerts', label: t.alerts},
    {to: '/settings/advanced', label: t.advanced},
] as const

/** Settings, a section each on the left, each its own address: Apply links straight to the recovery kit. */
export function SettingsLayout() {
    const waiting = staged(useQuery(machinesQuery).data ?? [])[0]
    return (
        <div className='flex flex-col gap-6'>
            <PageHeader
                as='h1'
                title={t.title}
            />
            <div className='grid gap-6 md:grid-cols-[12rem_minmax(0,1fr)]'>
                <nav
                    aria-label={t.title}
                    className='flex gap-1 overflow-x-auto md:flex-col md:self-start'
                >
                    {SECTIONS.map((section) => (
                        <Link
                            key={section.to}
                            to={section.to}
                            className='flex shrink-0 flex-col rounded-lg px-3 py-2 text-sm text-(--mz-text-dim) hover:bg-(--mz-well) hover:text-(--mz-text) aria-[current=page]:bg-(--mz-well) aria-[current=page]:font-medium aria-[current=page]:text-(--mz-text)'
                        >
                            {section.label}
                            {section.to === '/settings/updates' && waiting && (
                                <span className='text-xs font-normal text-(--mz-text-dim)'>
                                    {' '}
                                    {t.staged(waiting[0])}
                                </span>
                            )}
                        </Link>
                    ))}
                </nav>
                <div className='min-w-0'>
                    <Outlet />
                </div>
            </div>
        </div>
    )
}
