import createClient from 'openapi-fetch'

import {en} from '@/shared/i18n/en'

import {authFetch} from './authFetch'
import type {components, paths} from './schema'

export type Schemas = components['schemas']

/** Same origin: the service serves the UI, and `vite dev` proxies /api to it. */
export const api = createClient<paths>({fetch: authFetch})

/** The forze error envelope every refusal carries. */
type ErrorBody = {detail: string; code?: string | null}

export class ApiError extends Error {
    readonly status: number
    /** The service's machine-readable reason (`X-Error-Code`), such as `manager.step_up`. */
    readonly code: string | null
    readonly detail: string | null
    /** Seconds to wait, from `Retry-After`. */
    readonly retryAfter: number | null

    constructor(status: number, code: string | null, detail: string | null, retryAfter: number | null = null) {
        super(detail ?? `API request failed: ${status}`)
        this.status = status
        this.code = code
        this.detail = detail
        this.retryAfter = retryAfter
    }
}

const isErrorBody = (value: unknown): value is ErrorBody =>
    typeof value === 'object' && value !== null && typeof (value as {detail?: unknown}).detail === 'string'

/** The response data, or an `ApiError` for a non-2xx status: what a React Query function wants. */
export async function unwrap<D>(request: Promise<{data?: D; error?: unknown; response: Response}>): Promise<D> {
    const {data, error, response} = await request
    if (!response.ok) {
        const after = Number(response.headers.get('Retry-After'))
        throw new ApiError(
            response.status,
            response.headers.get('X-Error-Code'),
            isErrorBody(error) ? error.detail : null,
            after > 0 ? after : null,
        )
    }
    return data as D
}

/** Why a request failed, in the UI's words where the code is known, else in the service's own. */
export function errorText(error: unknown): string {
    if (error instanceof ApiError)
        return (error.code ? en.apiErrors[error.code] : undefined) ?? error.detail ?? en.errors.generic
    // By name, not instanceof: the abort reason may come from another realm's DOMException.
    if ((error as {name?: unknown} | null)?.name === 'TimeoutError') return en.errors.timeout
    if (error instanceof TypeError) return en.errors.offline
    return error instanceof Error ? error.message : en.errors.generic
}

export const isCode = (error: unknown, code: string) => error instanceof ApiError && error.code === code
