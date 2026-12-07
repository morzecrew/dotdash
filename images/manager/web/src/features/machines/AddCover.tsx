import {useId, useState} from 'react'

import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'

import type {Machine, TicketRequest} from './api'

const c = en.machines.overview.cover

type Product = NonNullable<TicketRequest['product']>
/** dotdash-utils' cover apps, in the order the dialog lists them: each its own channel. */
export const COVER_APPS: Product[] = ['vaultwarden', 'uptime-kuma', 'beszel', 'gotify', 'registry']

/**
 * Which cover app host's site serves, picked in a modal: each with what visitors see and how many sites serve it
 * already, the one fewest serve picked first (faces vary). Install makes the host's ticket (onInstall). swap, the app it
 * serves now: listed out, the new one installed beside it.
 */
export function AddCover({
    host,
    swap,
    all,
    open,
    onOpenChange,
    onInstall,
    pending,
}: {
    host: string
    swap?: string
    all: Machine[]
    open: boolean
    onOpenChange: (open: boolean) => void
    onInstall: (product: Product) => void
    pending: boolean
}) {
    const id = useId()
    const served = (p: Product) => all.filter((m) => m.site?.serves === 'app' && m.site.app === p).length
    const listed = COVER_APPS.filter((p) => p !== swap)
    const fewest = listed.reduce((a, b) => (served(b) < served(a) ? b : a))
    const [pick, setPick] = useState<Product>(fewest)
    return (
        <DialogFrame
            open={open}
            onOpenChange={onOpenChange}
            title={swap ? c.swapTitle(swap, host) : c.addTitle(host)}
            description={swap ? c.swapLine(swap, host) : c.addLine(host)}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    <Button
                        variant='primary'
                        loading={pending}
                        onClick={() => onInstall(pick)}
                    >
                        {c.install(pick)}…
                    </Button>
                </>
            }
        >
            <div
                role='radiogroup'
                aria-label={swap ? c.swapTitle(swap, host) : c.addTitle(host)}
            >
                {listed.map((p) => (
                    <label
                        key={p}
                        className='sp-choice'
                    >
                        <input
                            type='radio'
                            name={`${id}-app`}
                            className='k-check'
                            checked={pick === p}
                            onChange={() => setPick(p)}
                        />
                        <span className='sp-choice__main'>
                            <span>{p}</span>
                            <span className='sp-choice__meta'>
                                {c.looks[p]} · {c.served(served(p))}
                            </span>
                        </span>
                    </label>
                ))}
            </div>
        </DialogFrame>
    )
}
