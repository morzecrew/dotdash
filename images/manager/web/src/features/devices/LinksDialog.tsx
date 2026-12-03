import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    RadioGroup,
    RadioGroupItem,
} from '@morze/ui'
import {Check, Copy, Server, Waypoints} from 'lucide-react'
import {useEffect, useState} from 'react'

import {en} from '@/shared/i18n/en'

import type {Links} from './api'

const t = en.devices

type Link = Links['links'][number]

/**
 * A device's links and their QR codes, as the service draws them (SVG documents of paths alone, from segno): shown
 * while the dialog is open, kept in no cache, gone when it closes.
 */
export function LinksDialog({links, onClose}: {links: Links | null; onClose: () => void}) {
    return (
        <Dialog
            open={links !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent size='lg'>
                <DialogHeader>
                    <DialogTitle>{links && t.linksTitle(links.device)}</DialogTitle>
                    <DialogDescription>{t.linksDescription}</DialogDescription>
                </DialogHeader>
                {links?.pending && (
                    <Alert tone='warning'>
                        <AlertDescription>{links.pending}</AlertDescription>
                    </Alert>
                )}
                {links && links.links.length > 0 && (
                    <Picker
                        // A new device's links start at its first.
                        key={links.device}
                        links={links.links}
                    />
                )}
            </DialogContent>
        </Dialog>
    )
}

const host = (url: string) => new URL(url).host

function Kind({relay}: {relay: boolean}) {
    const Icon = relay ? Waypoints : Server
    return (
        <Badge
            variant='soft'
            tone={relay ? 'info' : undefined}
            className='shrink-0 gap-1'
        >
            <Icon className='size-3' />
            {relay ? t.throughRelay : t.direct}
        </Badge>
    )
}

/** The QR code of the link picked, beside every link to pick from; then the link itself, to copy. */
function Picker({links}: {links: Link[]}) {
    const [i, setI] = useState(0)
    const link = links[i]
    if (!link) return null
    return (
        <div className='grid items-start gap-6 sm:grid-cols-[15rem_1fr]'>
            <div className='flex flex-col items-center gap-2.5'>
                <div
                    role='img'
                    aria-label={t.qr(i + 1)}
                    className='aspect-square w-60 rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_-12px_rgb(0_0_0/0.25)] ring-1 ring-black/5 [&>svg]:block [&>svg]:size-full'
                    // The service's own SVG: a QR code's paths, and nothing that runs (the CSP runs no inline script).
                    dangerouslySetInnerHTML={{__html: link.qr}}
                />
                <p className='text-center text-xs text-(--mz-text-dim)'>{t.scan}</p>
            </div>
            <div className='flex min-w-0 flex-col gap-3'>
                {links.length > 1 && (
                    <RadioGroup
                        aria-label={t.linkChoice}
                        value={String(i)}
                        onValueChange={(v) => setI(Number(v))}
                        className='gap-1.5'
                    >
                        {links.map((l, j) => (
                            <label
                                key={l.url}
                                className='flex cursor-pointer items-center gap-3 rounded-xl border border-(--mz-border) px-3 py-2.5 transition-colors hover:bg-(--mz-row-hover) has-[[data-state=checked]]:border-(--mz-primary)/60 has-[[data-state=checked]]:bg-(--mz-primary)/8'
                            >
                                <RadioGroupItem value={String(j)} />
                                <span className='min-w-0 flex-1 truncate font-mono text-sm'>{host(l.url)}</span>
                                <Kind relay={l.relay} />
                            </label>
                        ))}
                    </RadioGroup>
                )}
                <div className='flex flex-col gap-2.5 rounded-xl bg-(--mz-well) p-3.5'>
                    <div className='flex items-center justify-between gap-2'>
                        {links.length > 1 ? (
                            <span className='text-xs font-medium tracking-wide text-(--mz-text-dim) uppercase'>
                                {t.linkChoice}
                            </span>
                        ) : (
                            <Kind relay={link.relay} />
                        )}
                        <CopyButton
                            key={link.url}
                            text={link.url}
                        />
                    </div>
                    <code className='font-mono text-xs leading-relaxed break-all text-(--mz-text) select-all'>
                        {link.url}
                    </code>
                </div>
            </div>
        </div>
    )
}

function CopyButton({text}: {text: string}) {
    const [copied, setCopied] = useState(false)
    useEffect(() => {
        if (!copied) return
        const timer = setTimeout(() => setCopied(false), 2000)
        return () => clearTimeout(timer)
    }, [copied])
    return (
        <Button
            variant='secondary'
            size='sm'
            onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
            {copied ? <Check /> : <Copy />}
            {copied ? en.common.copied : en.common.copy}
        </Button>
    )
}
