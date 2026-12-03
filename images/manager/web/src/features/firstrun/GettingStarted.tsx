import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Field,
    Input,
    Label,
    PageHeader,
    Textarea,
    toast,
} from '@morze/ui'
import {useMutation, useQueryClient, useSuspenseQuery} from '@tanstack/react-query'
import {Link} from '@tanstack/react-router'
import {Boxes, Check, ClipboardPaste, FilePenLine, History, KeyRound, PlugZap, Sparkles} from 'lucide-react'
import {useId, useState, type ReactNode} from 'react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {backupsQuery} from '@/features/backups/api'
import {RecoveryKitCard} from '@/features/backups/BackupsSettings'
import {devicesQuery} from '@/features/devices/api'
import {machinesQuery} from '@/features/machines/api'
import {AddMachineDialog, useChoices} from '@/features/machines/MachineEdit'
import {TakeOverDialog} from '@/features/machines/Tickets'
import {en} from '@/shared/i18n/en'
import {CredentialField} from '@/shared/ui/CredentialField'
import {FormError} from '@/shared/ui/FormError'

import {authorityQuery, makeAuthority, published, setBucket, testBucket, type Authority} from './api'

const t = en.start

function Step({
    n,
    title,
    description,
    done,
    children,
}: {
    n: number
    title: string
    description?: string
    done: boolean
    children?: ReactNode
}) {
    return (
        <Card>
            <CardHeader>
                <CardTitle className='flex items-center gap-3'>
                    <span
                        className={`grid size-7 place-items-center rounded-full text-xs font-semibold ${
                            done ? 'bg-(--mz-success) text-(--mz-success-fg)' : 'bg-(--mz-well) text-(--mz-text-dim)'
                        }`}
                    >
                        {done ? <Check className='size-4' /> : n}
                    </span>
                    {title}
                </CardTitle>
                {description && <CardDescription>{description}</CardDescription>}
                <CardAction>
                    <Badge
                        variant='soft'
                        tone={done ? 'success' : undefined}
                    >
                        {done ? t.done : t.todo}
                    </Badge>
                </CardAction>
            </CardHeader>
            {children && <CardContent className='flex flex-col gap-4'>{children}</CardContent>}
        </Card>
    )
}

/** The authority's view as an edit returned it, into the cache every step reads. */
function useAuthorityEdit<T>(run: (arg: T) => Promise<Authority>, done: string) {
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    return useMutation({
        mutationFn: (arg: T) => stepUp(() => run(arg)),
        onSuccess: (view) => {
            queryClient.setQueryData(authorityQuery.queryKey, view)
            void queryClient.invalidateQueries({queryKey: ['draft']})
            toast({title: done, tone: 'success'})
        },
    })
}

function BucketStep({authority}: {authority: Authority}) {
    const id = useId()
    const [target, setTarget] = useState(authority.target ?? '')
    const [credentials, setCredentials] = useState('')
    const save = useAuthorityEdit((creds: string | undefined) => setBucket(target.trim(), creds), t.saved)
    const test = useMutation({mutationFn: testBucket, onError: notifyError})
    return (
        <Step
            n={1}
            title={t.bucket}
            description={t.bucketDescription}
            done={!!authority.target}
        >
            <form
                className='flex flex-col gap-4'
                onSubmit={(e) => {
                    e.preventDefault()
                    save.mutate(credentials || undefined, {onSuccess: () => setCredentials('')})
                }}
            >
                <Field>
                    <Label htmlFor={id}>{t.target}</Label>
                    <Input
                        id={id}
                        className='font-mono text-xs'
                        value={target}
                        placeholder={t.targetPlaceholder}
                        pattern='[a-z0-9]+://\S+'
                        required
                        onChange={(e) => setTarget(e.target.value)}
                    />
                </Field>
                <CredentialField
                    label={t.credential}
                    hint={t.credentialHint}
                    kept={authority.credentials}
                    keptHint={t.credentialKept}
                    value={credentials}
                    onChange={setCredentials}
                    onDrop={() => save.mutate('')}
                    dropLabel={t.dropCredential}
                />
                <FormError error={save.error} />
                <div className='flex flex-wrap gap-2'>
                    <Button
                        type='submit'
                        loading={save.isPending}
                    >
                        {t.save}
                    </Button>
                    <Button
                        type='button'
                        variant='secondary'
                        disabled={!authority.target}
                        loading={test.isPending}
                        onClick={() => test.mutate()}
                    >
                        <PlugZap />
                        {t.test}
                    </Button>
                </div>
                {test.data && (
                    <Alert
                        tone={test.data.ok ? 'success' : 'warning'}
                        live
                    >
                        <AlertDescription>{test.data.said}</AlertDescription>
                    </Alert>
                )}
            </form>
        </Step>
    )
}

function AuthorityStep({authority}: {authority: Authority}) {
    const id = useId()
    const [pasting, setPasting] = useState(false)
    const [key, setKey] = useState('')
    const [identity, setIdentity] = useState('')
    const make = useAuthorityEdit(
        (pasted: {key: string; identity: string} | undefined) => makeAuthority(pasted),
        t.made,
    )
    const done = !!authority.public_key && !!authority.recipient
    return (
        <Step
            n={2}
            title={t.authority}
            description={t.authorityDescription}
            done={done}
        >
            {done && (
                <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm'>
                    <dt className='text-(--mz-text-dim)'>{t.publicKey}</dt>
                    <dd
                        data-testid='authority-public'
                        className='font-mono text-xs break-all'
                    >
                        {authority.public_key}
                    </dd>
                    <dt className='text-(--mz-text-dim)'>{t.recipient}</dt>
                    <dd className='font-mono text-xs break-all'>{authority.recipient}</dd>
                </dl>
            )}
            {!done && !pasting && (
                <div className='flex flex-wrap gap-2'>
                    <Button
                        disabled={!authority.target}
                        loading={make.isPending}
                        onClick={() => make.mutate(undefined)}
                    >
                        <Sparkles />
                        {t.generate}
                    </Button>
                    <Button
                        variant='secondary'
                        disabled={!authority.target}
                        onClick={() => setPasting(true)}
                    >
                        <ClipboardPaste />
                        {t.paste}
                    </Button>
                </div>
            )}
            {!done && pasting && (
                <form
                    className='flex flex-col gap-4'
                    onSubmit={(e) => {
                        e.preventDefault()
                        make.mutate({key, identity})
                    }}
                >
                    <Field>
                        <Label htmlFor={`${id}-key`}>{t.signingKey}</Label>
                        <Textarea
                            id={`${id}-key`}
                            className='font-mono text-xs'
                            rows={3}
                            value={key}
                            required
                            spellCheck={false}
                            autoComplete='off'
                            onChange={(e) => setKey(e.target.value)}
                        />
                    </Field>
                    <Field>
                        <Label htmlFor={`${id}-identity`}>{t.identity}</Label>
                        <Input
                            id={`${id}-identity`}
                            type='password'
                            className='font-mono text-xs'
                            value={identity}
                            required
                            autoComplete='off'
                            onChange={(e) => setIdentity(e.target.value)}
                        />
                    </Field>
                    <div className='flex gap-2'>
                        <Button
                            type='submit'
                            loading={make.isPending}
                        >
                            <KeyRound />
                            {t.pasteSubmit}
                        </Button>
                        <Button
                            type='button'
                            variant='ghost'
                            onClick={() => setPasting(false)}
                        >
                            {en.common.cancel}
                        </Button>
                    </div>
                </form>
            )}
            <FormError error={make.error} />
        </Step>
    )
}

function Path({
    icon,
    title,
    description,
    children,
}: {
    icon: ReactNode
    title: string
    description: string
    children?: ReactNode
}) {
    return (
        <div className='flex flex-col gap-3 rounded-xl border border-(--mz-border) p-4'>
            <span className='flex items-center gap-2 font-medium [&>svg]:size-4 [&>svg]:text-(--mz-primary-text)'>
                {icon}
                {title}
            </span>
            <p className='flex-1 text-sm text-(--mz-text-dim)'>{description}</p>
            {children && <div className='flex flex-wrap gap-2'>{children}</div>}
        </div>
    )
}

/** Until the first Publish: the bucket, the authority, the recovery kit, then the machines, the devices, Publish. */
export function GettingStarted() {
    const authority = useSuspenseQuery(authorityQuery).data
    const recovery = useSuspenseQuery(backupsQuery).data.recovery
    const machines = useSuspenseQuery(machinesQuery).data
    const devices = useSuspenseQuery(devicesQuery).data
    const choices = useChoices()
    const ready = !!authority.public_key && !!authority.recipient
    return (
        <div className='flex flex-col gap-4'>
            <PageHeader
                as='h1'
                title={t.title}
                description={t.description}
            />
            <BucketStep authority={authority} />
            <AuthorityStep authority={authority} />
            <Step
                n={3}
                title={t.kit}
                done={!!recovery}
            />
            {/* Always mounted: a kit just made to a new identity shows it in this card's dialog. */}
            <RecoveryKitCard />
            <Step
                n={4}
                title={en.nav.machines}
                description={t.paths}
                done={machines.some((m) => m.joined)}
            >
                <div className='grid gap-3 lg:grid-cols-3'>
                    <Path
                        icon={<History />}
                        title={t.takeOver}
                        description={t.takeOverDescription}
                    >
                        {ready && <TakeOverDialog choices={choices} />}
                    </Path>
                    <Path
                        icon={<Boxes />}
                        title={t.fresh}
                        description={t.freshDescription}
                    >
                        <Button
                            asChild
                            variant='secondary'
                        >
                            <Link to='/devices'>{t.freshAction}</Link>
                        </Button>
                        {ready && <AddMachineDialog />}
                    </Path>
                    <Path
                        icon={<KeyRound />}
                        title={t.restore}
                        description={t.restoreDescription}
                    />
                </div>
            </Step>
            <Step
                n={5}
                title={en.nav.devices}
                done={devices.length > 0}
            >
                <Button
                    asChild
                    variant='secondary'
                    className='w-fit'
                >
                    <Link to='/devices'>{t.freshAction}</Link>
                </Button>
            </Step>
            <Step
                n={6}
                title={t.publish}
                description={t.publishDescription}
                done={published(machines)}
            >
                <Button
                    asChild
                    className='w-fit'
                >
                    <Link to='/apply'>
                        <FilePenLine />
                        {t.publishAction}
                    </Link>
                </Button>
            </Step>
        </div>
    )
}
