import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Check, CircleArrowUp, CirclePause, Clock, FilePenLine, Lock, TriangleAlert} from 'lucide-react'
import {useState} from 'react'

import {notifyError} from '@/features/auth/StepUp'
import {machinesQuery} from '@/features/machines/api'
import {TicketDialog, useTickets} from '@/features/machines/Tickets'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {RowList} from '@/shared/ui/Card'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {Tip} from '@/shared/ui/Tip'
import {toast} from '@/shared/ui/Toast'

import {asEdit, draftChanged, draftIt, networkQuery, saveNetwork} from './api'
import {releasesOut, type Next, type NextRow} from './updates'

const t = en.network.next

const LEAD = {
    at: <Clock className='k-icon' />,
    draft: <FilePenLine className='k-icon' />,
    now: (
        <span className='k-status k-status--info'>
            <CircleArrowUp className='k-icon' />
        </span>
    ),
    ticket: (
        <span className='k-status k-status--warn'>
            <TriangleAlert className='k-icon' />
        </span>
    ),
    aside: <CirclePause className='k-icon' />,
}

/**
 * The rows of Next, in their order: the hour in mono (its tooltip says how far past it a machine starts) and the line,
 * then what happens; a machine that needs a ticket offers it, and a release set aside Draft it.
 */
export function NextRows({rows}: {rows: NextRow[]}) {
    const tickets = useTickets()
    const queryClient = useQueryClient()
    const draft = useMutation({
        mutationFn: (r: NextRow) => draftIt(r.line),
        onSuccess: async (_, r) => {
            await draftChanged(queryClient)
            toast({title: t.draftedAgain(r.aside ?? ''), icon: FilePenLine})
        },
        onError: notifyError,
    })
    return (
        <>
            <RowList>
                {rows.map((r) => (
                    <div
                        key={r.key}
                        className='k-row'
                    >
                        <span className='k-row__lead'>{LEAD[r.when]}</span>
                        <span className='k-row__main'>
                            <span className='k-row__title'>
                                {r.at && (
                                    <Tip
                                        content={t.hourTip}
                                        className='up-time'
                                    >
                                        {t.utc(r.at)}
                                    </Tip>
                                )}
                                {r.at ? `· ${r.title}` : r.title}
                            </span>
                            <span className='k-row__meta'>
                                {r.aside ? <Tip content={t.setAsideTip}>{r.meta}</Tip> : r.meta}
                            </span>
                        </span>
                        {r.aside && (
                            <span className='k-row__end'>
                                <Button
                                    size='sm'
                                    loading={draft.isPending && draft.variables.key === r.key}
                                    onClick={() => draft.mutate(r)}
                                >
                                    {t.draftIt}
                                </Button>
                            </span>
                        )}
                        {r.ticket && (
                            <span className='k-row__end'>
                                <Button
                                    size='sm'
                                    disabled={!r.ticket.machine.joined}
                                    loading={
                                        tickets.make.isPending && tickets.make.variables?.name === r.ticket.machine.name
                                    }
                                    onClick={() =>
                                        r.ticket &&
                                        tickets.make.mutate(
                                            {
                                                name: r.ticket.machine.name,
                                                body: {action: 'update', version: r.ticket.version},
                                            },
                                            {onError: notifyError},
                                        )
                                    }
                                >
                                    {t.makeTicket}
                                </Button>
                            </span>
                        )}
                    </div>
                ))}
            </RowList>
            <TicketDialog
                issued={tickets.issued}
                onClose={tickets.close}
            />
        </>
    )
}

/** Every line on its channel's newest: the releases out, said once. */
export function UpToDateRow() {
    const network = useSuspenseQuery(networkQuery).data
    const machines = useSuspenseQuery(machinesQuery).data
    return (
        <RowList>
            <div className='k-row'>
                <span className='k-row__lead'>
                    <Check className='k-icon' />
                </span>
                <span className='k-row__main'>
                    <span className='k-row__title'>{t.upToDate}</span>
                    <span className='k-row__meta'>{releasesOut(network, machines).join(' · ') || t.noneRead}</span>
                </span>
            </div>
        </RowList>
    )
}

/** Hold every update on: nothing installs, whatever a line says, until Release hold. */
export function HeldRow({next}: {next: Next}) {
    const [asking, setAsking] = useState(false)
    return (
        <RowList>
            <div className='k-row'>
                <span className='k-row__lead'>
                    <span className='k-status k-status--warn'>
                        <Lock className='k-icon' />
                    </span>
                </span>
                <span className='k-row__main'>
                    <span className='k-row__title'>{t.held}</span>
                    <span className='k-row__meta'>{t.heldMeta(next.behind)}</span>
                </span>
                <span className='k-row__end'>
                    <Button
                        size='sm'
                        onClick={() => setAsking(true)}
                    >
                        {en.network.hold.release}
                    </Button>
                </span>
            </div>
            <HoldDialog
                open={asking}
                onOpenChange={setAsking}
                hold={false}
            />
        </RowList>
    )
}

/** Hold every update, or release the hold, asked once: into the draft, out with the next Publish. */
export function HoldDialog({
    open,
    onOpenChange,
    hold,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    hold: boolean
}) {
    const h = en.network.hold
    const network = useSuspenseQuery(networkQuery).data
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () => saveNetwork({...asEdit(network), hold_updates: hold}),
        onSuccess: async () => {
            await draftChanged(queryClient)
            toast({title: en.machine.saved, tone: 'success'})
        },
        onError: notifyError,
    })
    return (
        <ConfirmDialog
            open={open}
            onOpenChange={onOpenChange}
            title={hold ? h.title : h.releaseTitle}
            description={hold ? h.line : h.releaseLine}
            confirm={hold ? h.confirm : h.releaseConfirm}
            icon={Lock}
            onConfirm={() => save.mutate()}
        />
    )
}
