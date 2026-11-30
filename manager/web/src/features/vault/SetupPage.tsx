import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Field,
    Input,
    Label,
    Separator,
    StepIndicator,
    ToggleGroup,
    ToggleGroupItem,
} from '@morze/ui'
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {useNavigate, useRouter} from '@tanstack/react-router'
import {Fingerprint, Smartphone} from 'lucide-react'
import {useId, useState} from 'react'

import {PasskeyEnrol, TotpEnrol} from '@/features/auth/Enrol'
import {en} from '@/shared/i18n/en'
import {AuthCard} from '@/shared/ui/AuthCard'
import {FormError} from '@/shared/ui/FormError'
import {PassphraseField} from '@/shared/ui/PassphraseField'

import {setup, statusQuery} from './api'
import {RestoreForm} from './RestoreForm'

const t = en.setup

export function SetupPage({step}: {step: 'vault' | 'factor'}) {
    const current = step === 'vault' ? 0 : 1
    return (
        <AuthCard
            title={step === 'vault' ? t.title : t.factorTitle}
            description={step === 'vault' ? t.description : t.factorDescription}
            aside={
                <StepIndicator
                    className='justify-center'
                    total={2}
                    current={current}
                    label={t.steps[current]}
                />
            }
        >
            {step === 'vault' ? <VaultOrRestore /> : <FirstFactor />}
        </AuthCard>
    )
}

/** A new vault, or one restored from a snapshot or a recovery kit. */
function VaultOrRestore() {
    const [restoring, setRestoring] = useState(false)
    return (
        <>
            <ToggleGroup
                type='single'
                appearance='segmented'
                className='w-full'
                aria-label={t.title}
                value={restoring ? 'restore' : 'fresh'}
                onValueChange={(v) => v && setRestoring(v === 'restore')}
            >
                <ToggleGroupItem
                    className='flex-1'
                    value='fresh'
                >
                    {t.fresh}
                </ToggleGroupItem>
                <ToggleGroupItem
                    className='flex-1'
                    value='restore'
                >
                    {t.restore}
                </ToggleGroupItem>
            </ToggleGroup>
            {restoring ? <RestoreForm /> : <Vault />}
        </>
    )
}

function Vault() {
    const id = useId()
    const [code, setCode] = useState('')
    const [passphrase, setPassphrase] = useState('')
    const [again, setAgain] = useState('')
    const queryClient = useQueryClient()
    const router = useRouter()
    const seal = useMutation({
        mutationFn: () => setup(code.trim(), passphrase),
        onSuccess: async (status) => {
            // Signed in by setup: on to the first factor.
            queryClient.setQueryData(statusQuery.queryKey, status)
            await router.invalidate()
        },
    })
    const mismatch = again.length > 0 && again !== passphrase
    return (
        <form
            className='flex flex-col gap-4'
            onSubmit={(e) => {
                e.preventDefault()
                if (!mismatch) seal.mutate()
            }}
        >
            <Field>
                <Label htmlFor={id}>{t.code}</Label>
                <Input
                    id={id}
                    name='code'
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className='font-mono'
                    autoComplete='off'
                    maxLength={64}
                    required
                    autoFocus
                />
                <p className='text-xs text-(--mz-text-dim)'>{t.codeHint}</p>
            </Field>
            <Separator />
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
            <Alert tone='warning'>
                <AlertDescription>{t.warning}</AlertDescription>
            </Alert>
            <FormError error={seal.error} />
            <Button
                type='submit'
                size='lg'
                loading={seal.isPending}
                disabled={mismatch || passphrase.length < 12}
            >
                {t.submit}
            </Button>
        </form>
    )
}

function FirstFactor() {
    const navigate = useNavigate()
    const done = () => void navigate({to: '/'})
    return (
        <div className='flex flex-col gap-5'>
            <section className='flex flex-col gap-3'>
                <h3 className='flex items-center gap-2 font-medium'>
                    <Fingerprint className='size-4' />
                    {en.passkeys.title}
                    <Badge
                        variant='soft'
                        tone='primary'
                    >
                        {t.passkeyRecommended}
                    </Badge>
                </h3>
                <PasskeyEnrol onDone={done} />
            </section>
            <Separator />
            <section className='flex flex-col gap-3'>
                <h3 className='flex items-center gap-2 font-medium'>
                    <Smartphone className='size-4' />
                    {en.totp.title}
                </h3>
                <TotpEnrol onDone={done} />
            </section>
        </div>
    )
}
