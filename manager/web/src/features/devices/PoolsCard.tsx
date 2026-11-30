import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, toast} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Plus, Trash2} from 'lucide-react'
import {useState} from 'react'

import {draftChanged} from '@/features/network/api'
import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'

import {poolsQuery, savePools} from './api'

const t = en.pools

type Row = {name: string; members: string}

const rows = (pools: Record<string, string[]>): Row[] =>
    Object.entries(pools).map(([name, members]) => ({name, members: members.join(' ')}))

/** The draft's pools, edited as rows and saved whole, as PUT /api/pools takes them. */
export function PoolsCard() {
    const pools = useSuspenseQuery(poolsQuery).data
    const [edited, setEdited] = useState<Row[] | null>(null)
    const shown = edited ?? rows(pools)
    const queryClient = useQueryClient()
    const save = useMutation({
        mutationFn: () =>
            savePools(
                Object.fromEntries(
                    shown
                        .filter((r) => r.name.trim())
                        .map((r) => [r.name.trim(), r.members.split(/[\s,]+/).filter(Boolean)]),
                ),
            ),
        onSuccess: async () => {
            await draftChanged(queryClient)
            setEdited(null)
            toast({title: t.saved, tone: 'success'})
        },
    })
    const change = (i: number, row: Partial<Row>) => setEdited(shown.map((r, j) => (j === i ? {...r, ...row} : r)))

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t.title}</CardTitle>
                <CardDescription>{t.description}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
                {shown.length === 0 && <p className='text-sm text-(--mz-text-dim)'>{t.none}</p>}
                {shown.map((row, i) => (
                    <div
                        key={i}
                        className='flex flex-wrap items-center gap-2'
                    >
                        <Input
                            className='w-40'
                            aria-label={t.name}
                            placeholder={t.name}
                            value={row.name}
                            onChange={(e) => change(i, {name: e.target.value})}
                        />
                        <Input
                            className='min-w-64 flex-1'
                            aria-label={`${t.members}: ${row.name}`}
                            placeholder={t.membersHint}
                            value={row.members}
                            onChange={(e) => change(i, {members: e.target.value})}
                        />
                        <Button
                            variant='ghost'
                            size='icon-sm'
                            tone='danger'
                            aria-label={`${t.remove} ${row.name}`}
                            onClick={() => setEdited(shown.filter((_, j) => j !== i))}
                        >
                            <Trash2 />
                        </Button>
                    </div>
                ))}
                <FormError error={save.error} />
                <div className='flex gap-2'>
                    <Button
                        variant='secondary'
                        size='sm'
                        onClick={() => setEdited([...shown, {name: '', members: ''}])}
                    >
                        <Plus />
                        {t.add}
                    </Button>
                    {edited && (
                        <Button
                            size='sm'
                            loading={save.isPending}
                            onClick={() => save.mutate()}
                        >
                            {en.common.save}
                        </Button>
                    )}
                </div>
            </CardContent>
        </Card>
    )
}
