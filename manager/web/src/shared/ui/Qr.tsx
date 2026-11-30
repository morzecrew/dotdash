import QRCode from 'qrcode'
import {useEffect, useRef} from 'react'

/** A QR code drawn in the browser: what it carries never leaves the page. */
export function Qr({text, label}: {text: string; label: string}) {
    const canvas = useRef<HTMLCanvasElement>(null)
    useEffect(() => {
        if (canvas.current) void QRCode.toCanvas(canvas.current, text, {margin: 2, width: 184})
    }, [text])
    return (
        <canvas
            ref={canvas}
            role='img'
            aria-label={label}
            className='rounded-lg bg-white shadow-md'
        />
    )
}
