import {Link} from '@tanstack/react-router'
import {AppWindow, Eye, Globe, Monitor, RadioTower, Server, type LucideIcon} from 'lucide-react'

/** Each machine kind's icon, as the sidebar, the graph and the tags draw it. */
export const KIND_ICON: Record<string, LucideIcon> = {
    server: Server,
    relay: RadioTower,
    canary: Eye,
    client: Monitor,
    utility: Globe,
    app: AppWindow,
}

/** A machine named in a row: a quiet tag with its kind's icon, opening its page; label, how to name it, else its name. */
export function MachineTag({name, kind, label}: {name: string; kind?: string; label?: string}) {
    const Icon = kind ? KIND_ICON[kind] : undefined
    return (
        <Link
            to='/machines/$name'
            params={{name}}
            className='k-mlink'
        >
            {Icon && <Icon className='k-icon' />}
            {label ?? name}
        </Link>
    )
}
