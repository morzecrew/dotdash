import {spawn, type ChildProcess} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

import {expect, type Page} from '@playwright/test'

const MANAGER = fileURLToPath(new URL('../..', import.meta.url))
const WEB = fileURLToPath(new URL('../dist', import.meta.url))
const SEEDED = fileURLToPath(new URL('./seeded.py', import.meta.url))
// A stand-in morzer, first on the service's PATH: an empty fleet on any target (e2e/bin/morzer).
const BIN = fileURLToPath(new URL('./bin', import.meta.url))

function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = createServer().listen(0, '127.0.0.1', () => {
            const address = server.address()
            server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error())))
        })
    })
}

/**
 * dotdash-manager serve on a spare port, with a data directory of its own, serving the built UI: the service as the
 * operator runs it, its one-time setup code read from its log as the operator reads it. Seeded, it is e2e/seeded.py
 * instead: the same service, set up with a network to publish and a fake morzer.
 */
export class Service {
    readonly data = mkdtempSync(join(tmpdir(), 'ddm-e2e-'))
    port = 0
    code: string | null = null
    private process: ChildProcess | null = null
    private exit: Promise<void> | null = null

    /** seed: a variant of e2e/seeded.py's network, "cdns" for one with CDNs in front of its machines, "latency" for
     * one whose canary reads a round trip it can split, "updating" for one whose server is mid-update, "rollout" for
     * one whose draft moves every machine to a new release. */
    constructor(
        private readonly seeded = false,
        private readonly seed?: 'cdns' | 'latency' | 'updating' | 'rollout' | 'utility' | 'cover',
    ) {}

    get url() {
        return `http://localhost:${this.port}`
    }

    async start(): Promise<void> {
        this.port ||= await freePort()
        const args = this.seeded
            ? ['python', SEEDED, this.data, String(this.port), WEB, ...(this.seed ? [this.seed] : [])]
            : ['dotdash-manager', 'serve', '--data', this.data, '--port', String(this.port), '--web', WEB]
        const child = spawn('uv', ['run', '--locked', ...args], {
            cwd: MANAGER,
            env: {...process.env, PATH: `${BIN}:${process.env.PATH ?? ''}`},
            stdio: ['ignore', 'ignore', 'pipe'],
        })
        this.process = child
        this.exit = new Promise((resolve) => child.once('exit', () => resolve()))
        const log = child.stderr
        if (!log) throw new Error('no log to read')
        await new Promise<void>((resolve, reject) => {
            child.once('exit', (code) => reject(new Error(`dotdash-manager exited with ${code} before it served`)))
            createInterface({input: log}).on('line', (line) => {
                if (process.env.SERVICE_LOG) console.log(line)
                this.code = /one-time code: (\S+)/.exec(line)?.[1] ?? this.code
                if (line.includes('Uvicorn running')) resolve()
            })
        })
    }

    /** Resolves once the process has exited: Lock makes it exit by itself. */
    async exited(): Promise<void> {
        await this.exit
        this.process = null
    }

    async stop(): Promise<void> {
        this.process?.kill('SIGTERM')
        await this.exited()
    }

    async dispose(): Promise<void> {
        await this.stop()
        rmSync(this.data, {recursive: true, force: true})
    }
}

export const PASSPHRASE = 'orbit candle maple tunnel'

/** Chromium's virtual authenticator, over CDP: a platform passkey with user verification, always present. */
export async function virtualAuthenticator(page: Page) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
            protocol: 'ctap2',
            transport: 'internal',
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    })
}

/** Every refusal of the service's CSP the page logs: the UI must run under it as it is. */
export function cspRefusals(page: Page): string[] {
    const refused: string[] = []
    page.on('console', (message) => {
        if (message.text().includes('Content Security Policy')) refused.push(message.text())
    })
    return refused
}

/** Setup with the code from the log, then a passkey as the first factor: signed in, on the Overview. */
export async function setUp(page: Page, service: Service) {
    await page.goto(service.url)
    await expect(page).toHaveURL(/\/setup$/)
    await page.getByLabel('Setup code').fill(service.code ?? '')
    await page.getByLabel('Passphrase', {exact: true}).fill(PASSPHRASE)
    await page.getByLabel('Passphrase again').fill(PASSPHRASE)
    await expect(page.getByText('Strong')).toBeVisible()
    await page.getByRole('button', {name: 'Seal and continue'}).click()

    await expect(page.getByText('Enrol a login factor')).toBeVisible()
    await page.getByLabel('Name').fill('Smoke key')
    await page.getByRole('button', {name: 'Create passkey'}).click()
    await expect(page).toHaveURL(/\/overview$/)
}
