import {useEffect, useState} from 'react'

/** The time now in ms, ticking every second while on, for an "ago" that counts on by itself. */
export function useNow(on = true): number {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        if (!on) return
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [on])
    return now
}
