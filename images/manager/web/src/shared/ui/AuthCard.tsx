import type {ReactNode} from 'react'

import {Logo} from './Logo'

type Props = {title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode}

/** The vault's and sign-in's screens: one card in the middle of the page, under the mark. */
export function AuthCard({title, description, children, aside}: Props) {
    return (
        <main className='lk-screen'>
            <Logo />
            <div className='lk-card'>
                <div className='lk-card__titles'>
                    <h1 className='lk-card__title'>{title}</h1>
                    {description && <p className='lk-card__desc'>{description}</p>}
                </div>
                {children}
            </div>
            {aside && <div className='lk-aside'>{aside}</div>}
        </main>
    )
}
