import {cn} from '@morze/ui'
import type {LucideIcon} from 'lucide-react'
import {Fragment, type ReactNode} from 'react'

export type ChainNode = {
    icon: LucideIcon
    /** The node's name; a machine's may be a link. */
    name: ReactNode
    /** The muted line under the name: a count, a figure ("2 relays", "upstream 24 ms"). */
    fig?: ReactNode
}

export type ChainLink = {
    /** Above the arrow: what the step does ("carry", "reaches") or its figure ("21 ms"). */
    label?: ReactNode
    /** Only the leg at fault: amber when slow, a red dash when down. Grey when healthy. */
    tone?: 'warn' | 'bad'
}

type Props = {
    /** Left to right: relays, the group, its servers. */
    nodes: ChainNode[]
    /** links[i] joins nodes[i] to nodes[i + 1]. */
    links?: ChainLink[]
    className?: string
}

/** A group's chain, relay → group → servers, with figures: grey arrows, colour only on a leg at fault. */
export function GroupChain({nodes, links = [], className}: Props) {
    return (
        <div className={cn('k-chain', className)}>
            {nodes.map(({icon: Icon, name, fig}, i) => (
                <Fragment key={i}>
                    {i > 0 && (
                        <div
                            className={cn(
                                'k-chain__link',
                                links[i - 1]?.tone && `k-chain__link--${links[i - 1]?.tone}`,
                            )}
                        >
                            {links[i - 1]?.label && <span className='k-chain__label'>{links[i - 1]?.label}</span>}
                            <span className='k-chain__line' />
                        </div>
                    )}
                    <div className='k-chain__node'>
                        <span className='k-chain__glyph'>
                            <Icon className='k-icon' />
                        </span>
                        <span className='k-chain__text'>
                            <span className='k-chain__name'>{name}</span>
                            {fig && <span className='k-chain__fig'>{fig}</span>}
                        </span>
                    </div>
                </Fragment>
            ))}
        </div>
    )
}
