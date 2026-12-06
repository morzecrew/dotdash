import {useMutation, useQueryClient, useQuery} from '@tanstack/react-query'
import {TriangleAlert} from 'lucide-react'

import {notifyError, useStepUp} from '@/features/auth/StepUp'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Card} from '@/shared/ui/Card'
import {SecretField} from '@/shared/ui/SecretField'
import {StatusText} from '@/shared/ui/StatusText'
import {toast} from '@/shared/ui/Toast'

import {cleanIpQuery, setCleanIp} from './api'

const t = en.cleanip

/** Settings › Advanced: the CleanIP key, write-only, that the servers' exits are looked up with; the last round. */
export function CleanIpKey() {
    const view = useQuery(cleanIpQuery).data
    const queryClient = useQueryClient()
    const stepUp = useStepUp()
    const save = useMutation({
        mutationFn: (key: string) => stepUp(() => setCleanIp(key)),
        onSuccess: (v) => {
            queryClient.setQueryData(cleanIpQuery.queryKey, v)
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
                        placeholder='cip_…'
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
