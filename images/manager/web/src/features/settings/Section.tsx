import {CircleX, Upload, Zap} from 'lucide-react'
import type {ReactNode} from 'react'

import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'

type Props = {
    title: string
    line: string
    /** When its changes take effect, said once: with Publish (an upload icon), or at once (a bolt). */
    applies: ReactNode
    publish?: boolean
    children: ReactNode
}

/** A settings section: its title and line, when its changes apply, then its cards. */
export function SettingsSection({title, line, applies, publish, children}: Props) {
    const Icon = publish ? Upload : Zap
    return (
        <div className='st-main'>
            <header className='st-head'>
                <h2 className='st-head__title'>{title}</h2>
                <p className='st-head__line'>{line}</p>
                <p className='st-applies'>
                    <Icon className='k-icon' />
                    <span>{applies}</span>
                </p>
            </header>
            {children}
        </div>
    )
}

type BarProps = {
    count: number
    /** Where they go: "goes out with Publish", "takes effect when saved". */
    says: ReactNode
    /** Why Save is off, in its place. */
    error?: ReactNode
    saving?: boolean
    /** "Save to draft", where they wait for Publish. */
    save?: string
    onDiscard: () => void
}

/** Sticky at the section's foot while something changed: how many, where they go, Discard and Save (its form's submit). */
export function SaveBar({count, says, error, saving, save = en.common.save, onDiscard}: BarProps) {
    const changes = en.settings.changes(count)
    return (
        <div
            role='region'
            aria-label={changes}
            className='k-savebar st-savebar'
        >
            <span className='k-savebar__text'>
                {error ? (
                    <span className='k-error inline-flex'>
                        <CircleX className='k-icon' />
                        {error}
                    </span>
                ) : (
                    <>
                        <span className='k-strong'>{changes}</span> · {says}
                    </>
                )}
            </span>
            <Button
                variant='ghost'
                size='sm'
                onClick={onDiscard}
            >
                {en.settings.discard}
            </Button>
            <Button
                type='submit'
                variant='primary'
                size='sm'
                disabled={!!error}
                loading={saving}
            >
                {save}
            </Button>
        </div>
    )
}
