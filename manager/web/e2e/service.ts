import {spawn, type ChildProcess} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const MANAGER = fileURLToPath(new URL('../..', import.meta.url))
const WEB = fileURLToPath(new URL('../dist', import.meta.url))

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
 * operator runs it, its one-time setup code read from its log as the operator reads it.
 */
export class Service {
    readonly data = mkdtempSync(join(tmpdir(), 'ddm-e2e-'))
    port = 0
    code: string | null = null
    private process: ChildProcess | null = null
    private exit: Promise<void> | null = null

    get url() {
        return `http://localhost:${this.port}`
    }

    async start(): Promise<void> {
        this.port ||= await freePort()
        const child = spawn(
            'uv',
            [
                'run',
                '--locked',
                'dotdash-manager',
                'serve',
                '--data',
                this.data,
                '--port',
                String(this.port),
                '--web',
                WEB,
            ],
            {cwd: MANAGER, stdio: ['ignore', 'ignore', 'pipe']},
        )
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
