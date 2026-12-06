import {useMutation, useQueryClient} from '@tanstack/react-query'
import {useRouter} from '@tanstack/react-router'
import {History} from 'lucide-react'
import {useId, useState} from 'react'

import type {Schemas} from '@/shared/api/client'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'
import {SegmentedControl} from '@/shared/ui/SegmentedControl'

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
            <p className='lk-card__desc'>{t.description}</p>
            <div className='k-field'>
                <label
                    className='k-label'
                    htmlFor={`${id}-code`}
                >
                    {en.setup.code}
                </label>
                <input
                    id={`${id}-code`}
                    className='k-input font-mono'
                    value={code}
                    autoComplete='off'
                    maxLength={64}
                    required
                    onChange={(e) => setCode(e.target.value)}
                />
                <span className='k-hint'>{en.setup.codeHint}</span>
            </div>
            <div className='k-field'>
                <span className='k-label'>{t.from}</span>
                <SegmentedControl
                    aria-label={t.from}
                    className='self-start'
                    value={source}
                    onChange={(v) => {
                        setSource(v)
                        setFile(null)
                    }}
                    options={[
                        {value: 'snapshot', label: t.snapshot},
                        {value: 'kit', label: t.kit},
                    ]}
                />
            </div>
            <div className='k-field'>
                <label
                    className='k-label'
                    htmlFor={`${id}-file`}
                >
                    {t.file}
                </label>
                <input
                    id={`${id}-file`}
                    key={source}
                    type='file'
                    accept='.json,application/json'
                    required
                    className='k-input py-1.5'
                    onChange={async (e) => {
                        const chosen = e.target.files?.[0]
                        setFile(chosen ? readRestoreFile(await chosen.text(), source) : null)
                    }}
                />
                {typeof file === 'string' ? (
                    <span className='k-error'>{file}</span>
                ) : (
                    <span className='k-hint'>{source === 'snapshot' ? t.snapshotHint : t.kitHint}</span>
                )}
            </div>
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
                className='w-full'
                loading={go.isPending}
                disabled={typeof file !== 'object' || file === null || mismatch}
            >
                <History className='k-icon' />
                {t.submit}
            </Button>
        </form>
    )
}
