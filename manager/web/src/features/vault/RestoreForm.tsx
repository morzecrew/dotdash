import {Button, Field, FieldHint, Input, Label, ToggleGroup, ToggleGroupItem} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {useRouter} from '@tanstack/react-router'
import {History} from 'lucide-react'
import {useId, useState} from 'react'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {restore, statusQuery} from './api'

const t = en.restore

type Source = 'snapshot' | 'kit'
type Restored = Pick<Schemas['Restore'], 'snapshot' | 'network'>

/** What a restore file holds: a snapshot, or a recovery kit's decrypted network; or why it is neither. */
export function readRestoreFile(text: string, source: Source): Restored | string {
    let value: unknown
    try {
        value = JSON.parse(text)
    } catch {
        return t.notJson
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return t.notJson
    if (source === 'kit') return {network: value as Record<string, unknown>}
    if ((value as {format?: unknown}).format !== 'dotdash-manager/snapshot/1') return t.notSnapshot
    return {snapshot: value as Schemas['Snapshot']}
}

/** The setup screen's Restore: the setup code, a snapshot or a kit's network, and its passphrase. */
export function RestoreForm() {
    const id = useId()
    const [code, setCode] = useState('')
    const [source, setSource] = useState<Source>('snapshot')
    const [file, setFile] = useState<Restored | string | null>(null)
    const [passphrase, setPassphrase] = useState('')
    const [again, setAgain] = useState('')
    const queryClient = useQueryClient()
    const router = useRouter()
    const mismatch = source === 'kit' && again.length > 0 && again !== passphrase
    const go = useMutation({
        mutationFn: () => restore({code: code.trim(), passphrase, ...(file as Restored)}),
        onSuccess: async (status) => {
            queryClient.setQueryData(statusQuery.queryKey, status)
            await router.invalidate()
        },
    })
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                if (typeof file === 'object' && file !== null && !mismatch) go.mutate()
            }}
        >
            <p className='text-sm text-(--mz-text-dim)'>{t.description}</p>
            <Field>
                <Label htmlFor={`${id}-code`}>{en.setup.code}</Label>
                <Input
                    id={`${id}-code`}
                    className='font-mono'
                    value={code}
                    autoComplete='off'
                    maxLength={64}
                    required
                    onChange={(e) => setCode(e.target.value)}
                />
                <FieldHint>{en.setup.codeHint}</FieldHint>
            </Field>
            <Field>
                <Label>{t.from}</Label>
                <ToggleGroup
                    type='single'
                    appearance='segmented'
                    size='sm'
                    aria-label={t.from}
                    value={source}
                    onValueChange={(v) => {
                        if (!v) return
                        setSource(v as Source)
                        setFile(null)
                    }}
                >
                    <ToggleGroupItem value='snapshot'>{t.snapshot}</ToggleGroupItem>
                    <ToggleGroupItem value='kit'>{t.kit}</ToggleGroupItem>
                </ToggleGroup>
            </Field>
            <Field>
                <Label htmlFor={`${id}-file`}>{t.file}</Label>
                <input
                    id={`${id}-file`}
                    key={source}
                    type='file'
                    accept='.json,application/json'
                    required
                    className='mz-input py-1.5 text-sm'
                    onChange={async (e) => {
                        const chosen = e.target.files?.[0]
                        setFile(chosen ? readRestoreFile(await chosen.text(), source) : null)
                    }}
                />
                {typeof file === 'string' ? (
                    <p className='text-sm text-(--mz-danger-text)'>{file}</p>
                ) : (
                    <FieldHint>{source === 'snapshot' ? t.snapshotHint : t.kitHint}</FieldHint>
                )}
            </Field>
            {source === 'snapshot' ? (
                <PassphraseField
                    label={t.passphraseThen}
                    value={passphrase}
                    onChange={setPassphrase}
                />
            ) : (
                <>
                    <PassphraseField
                        value={passphrase}
                        onChange={setPassphrase}
                        choosing
                    />
                    <PassphraseField
                        name='again'
                        label={en.passphrase.confirm}
                        value={again}
                        onChange={setAgain}
                    />
                    {mismatch && <p className='text-sm text-(--mz-danger-text)'>{en.passphrase.mismatch}</p>}
                </>
            )}
            <FormError error={go.error} />
            <Button
                type='submit'
                size='lg'
                loading={go.isPending}
                disabled={typeof file !== 'object' || file === null || mismatch}
            >
                <History />
                {t.submit}
            </Button>
        </form>
    )
}
