import {useEffect} from 'react'

const LOCK = 'data-scroll-locked'

/**
 * react-remove-scroll-bar, which Radix's modals lock the page's scroll with, minus its `<style>` element: the
 * service's CSP refuses inline styles. vite.config.ts aliases the package here; the attribute it counts on <body> is
 * what styles.css locks the scroll by. Its gap measuring goes with it: `scrollbar-gutter` keeps the page still.
 * react-remove-scroll takes RemoveScrollBar alone from it (its class names come from `/constants`, not aliased).
 */
export function RemoveScrollBar() {
    useEffect(() => {
        const body = document.body
        body.setAttribute(LOCK, String(Number(body.getAttribute(LOCK) ?? 0) + 1))
        return () => {
            const left = Number(body.getAttribute(LOCK)) - 1
            if (left > 0) body.setAttribute(LOCK, String(left))
            else body.removeAttribute(LOCK)
        }
    }, [])
    return null
}
