import {useQuery} from '@tanstack/react-query'
import {Link, Outlet} from '@tanstack/react-router'

import {machinesQuery} from '@/features/machines/api'
import {networkQuery} from '@/features/network/api'
import {outRelease} from '@/features/overview/overview'
import {en} from '@/shared/i18n/en'
import {PageHeader} from '@/shared/ui/PageHeader'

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
    const network = useQuery(networkQuery).data
    const machines = useQuery(machinesQuery).data
    const out = network && machines ? outRelease(network, machines) : null
    return (
        <>
            <PageHeader title={t.title} />
            <div className='st-layout'>
                <nav
                    aria-label={t.sections}
                    className='k-vtabs st-nav'
                >
                    {SECTIONS.map((section) => (
                        <Link
                            key={section.to}
                            to={section.to}
                            className='k-vtab'
                            activeProps={{className: 'is-active'}}
                        >
                            {section.label}
                            {section.to === '/settings/updates' && out?.behind ? (
                                <span
                                    className='st-nav__new'
                                    title={t.out(out.version)}
                                >
                                    {out.version}
                                </span>
                            ) : null}
                        </Link>
                    ))}
                </nav>
                <Outlet />
            </div>
        </>
    )
}
