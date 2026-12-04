import {useQuery, useSuspenseQuery} from '@tanstack/react-query'
import {Check, Clock, Copy, Lock, QrCode} from 'lucide-react'
import {useState} from 'react'

import {useStepUp} from '@/features/auth/StepUp'
import {errorText} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'
import {Skeleton} from '@/shared/ui/EmptyState'
import {toast} from '@/shared/ui/Toast'

import {deviceLinks, poolHostsQuery, type Device, type Links} from './api'
import {RadioList} from './Choices'

const t = en.devices

type Link = Links['links'][number]

/**
 * A device's links, its own modal: each subscription URL by the host it enters through, the QR code of the one picked
 * (the service's SVG, paths alone, from segno), and a copy button on each. They are credentials: fetched after a
 * step-up, kept in no cache, gone when it closes, and the URL itself is copied, never printed.
 */
export function LinksDialog({device, onClose}: {device: Device; onClose: () => void}) {
    const stepUp = useStepUp()
    const links = useQuery({
        queryKey: ['links', device.id],
        queryFn: () => stepUp(() => deviceLinks(device.id)),
        gcTime: 0,
        staleTime: Infinity,
        retry: false,
        refetchOnWindowFocus: false,
    })
    const cancelled = links.error instanceof Error && links.error.name === 'StepUpCancelled'
    return (
        <DialogFrame
            open
            onOpenChange={(open) => !open && onClose()}
            size='md'
            title={t.linksTitle(device.name)}
            description={[device.group, device.desktop && t.desktop, links.data && t.linkCount(links.data.links.length)]
                .filter(Boolean)
                .join(' · ')}
        >
            <div className='k-fields'>
                {links.isPending && (
                    <div className='k-links'>
                        <Skeleton className='h-38 w-38 rounded-[10px]' />
                        <div className='flex flex-col gap-3'>
                            <Skeleton className='h-5 w-3/4' />
                            <Skeleton className='h-5 w-1/2' />
                        </div>
                    </div>
                )}
                {cancelled && (
                    <div className='k-locked'>
                        {t.linksLocked}
                        <Button onClick={() => void links.refetch()}>
                            <QrCode className='k-icon' />
                            {t.showLinks}
                        </Button>
                    </div>
                )}
                {links.isError && !cancelled && (
                    <div
                        className='k-callout'
                        role='status'
                    >
                        <Clock className='k-icon' />
                        <span>{errorText(links.error)}</span>
                    </div>
                )}
                {links.data?.pending && (
                    <div className='k-callout'>
                        <Clock className='k-icon' />
                        <span>{links.data.pending}</span>
                    </div>
                )}
                {!!links.data?.links.length && <Picker links={links.data.links} />}
                {!!links.data?.links.length && (
                    <div className='k-callout'>
                        <Lock className='k-icon' />
                        <span>{t.credential(device.name)}</span>
                    </div>
                )}
            </div>
        </DialogFrame>
    )
}

const hostOf = (url: string) => new URL(url).hostname

/** The QR code of the link picked, beside every link to pick from, each copied whole by its own button. */
function Picker({links}: {links: Link[]}) {
    const hosts = useSuspenseQuery(poolHostsQuery).data
    const [i, setI] = useState(0)
    const link = links[i]
    if (!link) return null
    // Through a relay: the relay whose entry the host is, when the manager knows it from its facts.
    const via = (l: Link) => {
        if (!l.relay) return t.directLink
        const relay = hosts.find((h) => h.kind === 'relay' && h.host === hostOf(l.url))?.of
        return relay ? t.throughRelay(relay) : t.throughARelay
    }
    return (
        <div className='k-links'>
            <div>
                <div
                    className='k-qr'
                    role='img'
                    aria-label={t.qr(i + 1)}
                    // The service's own SVG: a QR code's paths, and nothing that runs (the CSP runs no inline script).
                    dangerouslySetInnerHTML={{__html: link.qr}}
                />
                <p className='k-links__caption'>{t.scan}</p>
            </div>
            <RadioList
                label={t.linkChoice}
                value={String(i)}
                onChange={(v) => setI(Number(v))}
                options={links.map((l, j) => ({
                    value: String(j),
                    label: (
                        <span className='k-code'>
                            <span className='k-code__text'>{hostOf(l.url)}</span>
                        </span>
                    ),
                    hint: via(l),
                    end: (
                        <CopyLink
                            url={l.url}
                            label={t.copyLink(via(l))}
                        />
                    ),
                }))}
            />
        </div>
    )
}

function CopyLink({url, label}: {url: string; label: string}) {
    const [copied, setCopied] = useState(false)
    const Icon = copied ? Check : Copy
    return (
        <Button
            variant='ghost'
            size='sm'
            icon
            aria-label={label}
            onClick={() =>
                void navigator.clipboard.writeText(url).then(() => {
                    setCopied(true)
                    toast({title: en.common.copied, icon: Check})
                    setTimeout(() => setCopied(false), 2000)
                })
            }
        >
            <Icon className='k-icon' />
        </Button>
    )
}
