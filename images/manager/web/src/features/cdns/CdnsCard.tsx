import {useQuery} from '@tanstack/react-query'
import {Cloud} from 'lucide-react'

import type {CdnRef} from '@/shared/cdn'
import {en} from '@/shared/i18n/en'
import {Card, RowLink, RowList} from '@/shared/ui/Card'

import {cdnsQuery} from './api'
import {CdnState} from './CdnsPage'
import {cdnLabel, stateOf} from './model'

const t = en.cdns
const o = en.machines.overview

/**
 * A relay's or server's CDNs on its Overview, each opening its page, with its kind, hosts and state; a host its relay
 * reports that no CDN holds opens the CDNs page, where it can be made one. None, no card. A canary's CDNs card
 * (machines/Overview.tsx Cdns) draws its rows the same way, with its own readings at the end.
 */
export function CdnsCard({refs}: {refs: CdnRef[]}) {
    const views = new Map((useQuery(cdnsQuery).data ?? []).map((c) => [c.id, c]))
    const named = refs.filter((r) => r.id).length
    if (!refs.length) return null
    return (
        <Card
            title={o.cdns}
            meta={named ? o.cdnsCard(named) : undefined}
        >
            <RowList>
                {refs.map((r) => {
                    const view = r.id ? views.get(r.id) : undefined
                    const hosts = r.hosts.length === 1 ? r.hosts[0] : o.hostsCount(r.hosts.length)
                    const meta = [t.kinds[r.kind], r.id ? hosts : o.notInCdn].join(' · ')
                    return r.id ? (
                        <RowLink
                            key={r.id}
                            to='/cdns/$id'
                            params={{id: r.id}}
                            icon={Cloud}
                            title={cdnLabel(r)}
                            meta={meta}
                            end={view && <CdnState cdn={view} />}
                            endMeta={view?.through != null && stateOf(view).tone !== 'muted' ? t.page.over : undefined}
                        />
                    ) : (
                        <RowLink
                            key={r.hosts[0]}
                            to='/cdns'
                            icon={Cloud}
                            title={<span className='k-mono k-dim'>{r.hosts[0]}</span>}
                            meta={meta}
                        />
                    )
                })}
            </RowList>
        </Card>
    )
}
