import {Card, CardContent, CardDescription, CardHeader, CardTitle} from '@morze/ui'
import type {ReactNode} from 'react'

import {Logo} from './Logo'

type Props = {title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode}

/** The vault's and sign-in's screens: one card in the middle of the page, under the mark. */
export function AuthCard({title, description, children, aside}: Props) {
    return (
        <main className='grid min-h-dvh place-items-center p-4'>
            <div className='flex w-full max-w-md flex-col gap-6'>
                <div className='flex justify-center'>
                    <Logo />
                </div>
                <Card elevation='raised'>
                    <CardHeader>
                        <CardTitle className='text-lg'>
                            <h1>{title}</h1>
                        </CardTitle>
                        {description && <CardDescription>{description}</CardDescription>}
                    </CardHeader>
                    <CardContent className='flex flex-col gap-5'>{children}</CardContent>
                </Card>
                {aside && <div className='text-center text-sm text-(--mz-text-dim)'>{aside}</div>}
            </div>
        </main>
    )
}
