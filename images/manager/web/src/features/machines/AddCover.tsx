import {ArrowLeftRight, Plus, Trash2} from 'lucide-react'
import {useId, useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {DialogFrame} from '@/shared/ui/Dialog'

import {kindLabel, type Machine, type TicketRequest} from './api'
import {useTickets} from './Tickets'

const c = en.machines.overview.cover

type Product = NonNullable<TicketRequest['product']>
/** dotdash-utils' cover apps, in the order the dialog lists them: each its own channel. */
export const COVER_APPS: Product[] = ['vaultwarden', 'uptime-kuma', 'beszel', 'gotify', 'registry']

/**
 * A host's cover tickets, for its Cover card and its apps' pages: an app installed on it (beside the one it serves, for
 * a swap), one installed by hand taken over, an app uninstalled. Each makes its ticket; the caller shows TicketDialog.
 */
export function useCover(host: string) {
    const tickets = useTickets()
    const onHost = (action: 'install' | 'takeover', product: Product, done?: () => void) =>
        tickets.make.mutate(
            {name: host, body: {action, product}, label: en.machine.appOn(product, host)},
            {onError: notifyError, onSuccess: () => done?.()},
        )
    const uninstall = (app: Machine, done?: () => void) =>
        tickets.make.mutate(
            {name: app.name, body: {action: 'uninstall'}, label: en.machine.appOn(kindLabel(app), host)},
            {onError: notifyError, onSuccess: () => done?.()},
        )
    return {...tickets, onHost, uninstall}
}

type Choice = Product | 'keep' | 'pages'

/**
 * What host's site serves, changed in one modal: keep the app it serves, swap it for another (installed beside it),
 * or back to the bundled page (the app uninstalled); with none served, which app to add. Each app says what visitors
 * see and how many sites serve it already, the one fewest serve picked first (faces vary). The button says what the
 * ticket does; only an uninstall is red.
 */
export function ChangeCover({
    host,
    serving,
    all,
    open,
    onOpenChange,
    onInstall,
    onUninstall,
    pending,
}: {
    host: string
    /** The followed app the site serves, which the modal keeps, swaps or uninstalls; none to add the first. */
    serving?: Machine
    all: Machine[]
    open: boolean
    onOpenChange: (open: boolean) => void
    onInstall: (product: Product) => void
    onUninstall: (app: Machine) => void
    pending: boolean
}) {
    const id = useId()
    const served = (p: Product) => all.filter((m) => m.site?.serves === 'app' && m.site.app === p).length
    const listed = COVER_APPS.filter((p) => p !== serving?.product)
    const fewest = listed.reduce((a, b) => (served(b) < served(a) ? b : a))
    const [pick, setPick] = useState<Choice>(fewest)
    const name = serving && kindLabel(serving)
    const title = c.changeTitle(host)
    const choice = (value: Choice, label: string, meta: string) => (
        <label
            key={value}
            className='sp-choice'
        >
            <input
                type='radio'
                name={`${id}-app`}
                className='k-check'
                checked={pick === value}
                onChange={() => setPick(value)}
            />
            <span className='sp-choice__main'>
                <span>{label}</span>
                <span className='sp-choice__meta'>{meta}</span>
            </span>
        </label>
    )
    const group = (label: string) => <span className='sp-group'>{label}</span>
    const go =
        pick === 'keep' ? (
            <Button
                variant='primary'
                disabled
            >
                {c.nothing}
            </Button>
        ) : pick === 'pages' ? (
            <Button
                variant='danger'
                loading={pending}
                onClick={() => serving && onUninstall(serving)}
            >
                <Trash2 className='k-icon' />
                {c.uninstall(name ?? '')}…
            </Button>
        ) : (
            <Button
                variant='primary'
                loading={pending}
                onClick={() => onInstall(pick)}
            >
                {serving ? <ArrowLeftRight className='k-icon' /> : <Plus className='k-icon' />}
                {serving ? c.swapTo(pick) : c.install(pick)}…
            </Button>
        )
    return (
        <DialogFrame
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            description={c.changeLine(host, name)}
            footer={
                <>
                    <Button
                        variant='ghost'
                        className='ml-auto'
                        onClick={() => onOpenChange(false)}
                    >
                        {en.common.cancel}
                    </Button>
                    {go}
                </>
            }
        >
            <div
                role='radiogroup'
                aria-label={title}
            >
                {serving && (
                    <>
                        {group(c.servingNow)}
                        {choice('keep', name ?? '', c.keep(c.looks[serving.product ?? ''] ?? '', serving.release))}
                        {group(c.swapGroup)}
                    </>
                )}
                {listed.map((p) => choice(p, p, `${c.looks[p]} · ${c.served(served(p))}`))}
                {serving && (
                    <>
                        {group(c.noAppGroup)}
                        {choice('pages', c.pages, c.pagesChoiceLine(name ?? ''))}
                    </>
                )}
            </div>
        </DialogFrame>
    )
}
