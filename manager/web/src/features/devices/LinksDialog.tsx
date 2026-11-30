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
    toast,
} from '@morze/ui'
import {Copy} from 'lucide-react'

import {en} from '@/shared/i18n/en'

import type {Links} from './api'

const t = en.devices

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
                <ul className='flex flex-col gap-4'>
                    {links?.links.map((link, i) => (
                        <li
                            key={link.url}
                            className='flex flex-col gap-4 rounded-xl border border-(--mz-border) p-4 sm:flex-row sm:items-center'
                        >
                            <div
                                role='img'
                                aria-label={t.qr(i + 1)}
                                className='shrink-0 self-center rounded-lg bg-white p-1 shadow-md [&>svg]:size-44'
                                // The service's own SVG: a QR code's paths, and nothing that runs (the CSP runs no inline script).
                                dangerouslySetInnerHTML={{__html: link.qr}}
                            />
                            <div className='flex min-w-0 flex-1 flex-col gap-2'>
                                <Badge
                                    variant='soft'
                                    tone={link.relay ? 'info' : undefined}
                                    className='w-fit'
                                >
                                    {link.relay ? t.throughRelay : t.toServer}
                                </Badge>
                                <code className='rounded-md bg-(--mz-well) px-2 py-1.5 font-mono text-xs break-all'>
                                    {link.url}
                                </code>
                                <Button
                                    variant='secondary'
                                    size='sm'
                                    className='w-fit'
                                    onClick={() =>
                                        void navigator.clipboard
                                            .writeText(link.url)
                                            .then(() => toast({title: en.common.copied}))
                                    }
                                >
                                    <Copy />
                                    {en.common.copy}
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            </DialogContent>
        </Dialog>
    )
}
