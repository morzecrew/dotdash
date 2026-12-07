import {useMutation, useQueryClient, useQuery} from '@tanstack/react-query'
import {TriangleAlert} from 'lucide-react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Card} from '@/shared/ui/Card'
import {SecretField} from '@/shared/ui/SecretField'
import {StatusText} from '@/shared/ui/StatusText'
import {toast} from '@/shared/ui/Toast'

import {cleanIpQuery, ipapiQuery, setCleanIp, setIpapi} from './api'

type Source = {
    query: typeof cleanIpQuery
    set: typeof setCleanIp
    t: Pick<
        typeof en.cleanip,
        'title' | 'line' | 'key' | 'keyHint' | 'drop' | 'on' | 'off' | 'read' | 'checked' | 'remaining' | 'notRead'
    >
    placeholder?: string
}

/** Settings › Advanced: the CleanIP key, write-only, that the servers' exits are looked up with; the last round. */
export const CleanIpKey = () => (
    <SourceKey
        query={cleanIpQuery}
        set={setCleanIp}
        t={en.cleanip}
        placeholder='cip_…'
    />
)

/** Settings › Advanced: ipapi.is's key, for a second word on each exit, as CleanIP's. */
export const IpapiKey = () => (
    <SourceKey
        query={ipapiQuery}
        set={setIpapi}
        t={{...en.cleanip, ...en.ipapi}}
    />
)

function SourceKey({query, set, t, placeholder}: Source) {
    const view = useQuery(query).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const save = useMutation({
        mutationFn: (key: string) => stepUp(() => set(key)),
        onSuccess: (v) => {
            queryClient.setQueryData(query.queryKey, v)
            void queryClient.invalidateQueries({queryKey: ['machines']})
            void queryClient.invalidateQueries({queryKey: ['topology']})
            toast({title: v.key ? t.on : t.off, tone: 'success'})
        },
    })
    if (!view) return null
    const failed = view.state === 'failed'
    return (
        <>
            <h3 className='st-sub'>
                {t.title} <span>{t.line}</span>
            </h3>
            <Card
                foot={
                    view.key &&
                    (failed ? (
                        <StatusText
                            tone='warn'
                            icon={TriangleAlert}
                        >
                            {view.why}
                        </StatusText>
                    ) : view.read_at ? (
                        <span>
                            {[
                                t.read(ago(view.read_at)),
                                t.checked(view.checked ?? 0),
                                view.remaining != null && t.remaining(view.remaining),
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                    ) : (
                        <span>{t.notRead}</span>
                    ))
                }
            >
                <div className='k-card__body st-rows'>
                    <SecretField
                        label={t.key}
                        hint={t.keyHint}
                        placeholder={placeholder}
                        kept={view.key}
                        onSave={(key) => save.mutateAsync(key.trim())}
                        onDrop={() => save.mutate('', {onError: notifyError})}
                        dropLabel={t.drop}
                    />
                </div>
            </Card>
        </>
    )
}
