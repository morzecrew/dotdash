import {cn, DropdownMenu, DropdownMenuTrigger, useMorzeTheme} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {getRouteApi, Link, Outlet, useNavigate, useRouterState} from '@tanstack/react-router'
import {
    ChevronRight,
    Cloud,
    FilePenLine,
    KeyRound,
    LayoutDashboard,
    Lock,
    LogOut,
    Moon,
    Network,
    PanelLeft,
    Server,
    Settings,
    ShieldCheck,
    Smartphone,
    Sun,
    UserRound,
    type LucideIcon,
} from 'lucide-react'
import {useState, type ReactNode} from 'react'

import {applyQuery, deploymentsQuery, type Deployment} from '@/features/apply/api'
import {rollout} from '@/features/apply/rollout'
import {signOut} from '@/features/auth/api'
import {notifyError} from '@/features/auth/StepUp'
import {cdnsQuery} from '@/features/cdns/api'
import {cdnLabel} from '@/features/cdns/model'
import {checksQuery, toLookAt} from '@/features/checks/api'
import {machinesQuery, shownName} from '@/features/machines/api'
import {lock, Locking} from '@/features/vault/api'
import {LockedScreen} from '@/features/vault/LockedScreen'
import {ago} from '@/shared/format'
import {en} from '@/shared/i18n/en'
import {Button} from '@/shared/ui/Button'
import {ConfirmDialog} from '@/shared/ui/Dialog'
import {Logo} from '@/shared/ui/Logo'
import {MenuContent, MenuItem, MenuLabel, MenuSeparator} from '@/shared/ui/Menu'
import {Hint} from '@/shared/ui/Tip'

type To = '/overview' | '/machines' | '/cdns' | '/topology' | '/checks' | '/devices' | '/apply' | '/settings'
type Item = {to: To; label: string; icon: LucideIcon}

const NETWORK: Item[] = [
    {to: '/overview', label: en.nav.overview, icon: LayoutDashboard},
    {to: '/machines', label: en.nav.machines, icon: Server},
    {to: '/cdns', label: en.nav.cdns, icon: Cloud},
    {to: '/topology', label: en.nav.topology, icon: Network},
    {to: '/checks', label: en.nav.checks, icon: ShieldCheck},
]
const DRAFT: Item[] = [
    {to: '/devices', label: en.nav.devices, icon: Smartphone},
    {to: '/apply', label: en.nav.apply, icon: FilePenLine},
]
const SETTINGS: Item = {to: '/settings', label: en.nav.settings, icon: Settings}

/** The second crumb's words, where the address alone doesn't say them. */
const SUBSECTIONS: Partial<Record<string, string>> = {
    general: en.settings.general,
    updates: en.settings.updates,
    login: en.settings.login,
    backups: en.settings.backups,
    alerts: en.settings.alerts,
    advanced: en.settings.advanced,
}

const route = getRouteApi('/_app')
const now = () => Date.now() / 1000
const COLLAPSED = 'dotdash-sidebar-collapsed'
const stored = () => {
    try {
        return localStorage.getItem(COLLAPSED) === '1'
    } catch {
        return false
    }
}
/** A deployment some machine has still to pick up: worth reading again soon. */
const busy = (d?: Deployment) => !!d?.machines.some((m) => m.state === 'sent')

type Pill =
    | {kind: 'publishing'; done: number; of: number}
    | {kind: 'draft'; count: number; blocked: boolean}
    | {kind: 'published'; revision: number; at: number}

/**
 * The draft as the shell shows it on every page: what Publish would send (every machine's changes, as Apply counts
 * them), a rollout on its way, or else the last Publish.
 */
function useDraft(): {pill: Pill | null; count: number; drafted: boolean} {
    const preview = useQuery(applyQuery).data
    const deployments = useQuery({
        ...deploymentsQuery,
        refetchInterval: (query) => (busy(query.state.data?.[0]) ? 10_000 : 60_000),
    }).data
    const latest = deployments?.[0]
    const machines = useQuery({...machinesQuery, enabled: busy(latest), refetchInterval: 10_000}).data
    const send = preview?.machines.filter((m) => m.state === 'first' || m.state === 'changed') ?? []
    const count = send.reduce((n, m) => n + (m.changes?.length ?? 0), 0)
    const drafted = !!preview && (preview.edited || send.length > 0)
    const going = latest && machines && busy(latest) ? rollout(latest, machines, now()) : null
    if (going && going.done < going.of)
        return {pill: {kind: 'publishing', done: going.done, of: going.of}, count, drafted}
    if (preview && drafted) {
        const blocked = preview.blocked.length > 0 || preview.waiting.length > 0
        return {pill: {kind: 'draft', count, blocked}, count, drafted}
    }
    const published = deployments?.find((d) => d.cause === 'publish' && d.revision != null)
    if (published?.revision != null)
        return {pill: {kind: 'published', revision: published.revision, at: published.at}, count, drafted}
    return {pill: null, count, drafted}
}

/** The frame every page sits in: the sidebar's sections, the top bar, and the page. */
export function AppShell() {
    const [locking, setLocking] = useState(false)
    const [collapsed, setCollapsed] = useState(stored)
    const toggle = () => {
        try {
            localStorage.setItem(COLLAPSED, collapsed ? '0' : '1')
        } catch {
            // Site data blocked: it holds for this visit.
        }
        setCollapsed(!collapsed)
    }

    // Drawn from this chunk: the service is gone in a moment, and with it every chunk not loaded yet.
    if (locking) return <LockedScreen />

    return (
        <Locking value={() => setLocking(true)}>
            <div className='k-shell min-h-dvh'>
                <Sidebar
                    collapsed={collapsed}
                    onToggle={toggle}
                />
                <div className='k-main'>
                    <TopBar onLocked={() => setLocking(true)} />
                    <main className='k-content'>
                        <Outlet />
                    </main>
                </div>
            </div>
        </Locking>
    )
}

type Counter = {n: number | null; label: string; tone: 'warn' | 'draft'}

function Sidebar({collapsed, onToggle}: {collapsed: boolean; onToggle: () => void}) {
    const {version} = route.useRouteContext()
    const pathname = useRouterState({select: (state) => state.location.pathname})
    // Checks failing, and warnings no one set aside.
    const looking = toLookAt(useQuery(checksQuery).data ?? [])
    const {count, drafted} = useDraft()
    const counters: Partial<Record<To, Counter>> = {
        ...(looking > 0 && {'/checks': {n: looking, label: en.checks.navCount(looking), tone: 'warn'}}),
        ...(drafted && {'/apply': {n: count || null, label: en.nav.applyCount(count), tone: 'draft'}}),
    }
    const item = (it: Item) => {
        const counter = counters[it.to]
        const link = (
            <Link
                key={it.to}
                to={it.to}
                className={cn('k-nav__item', pathname.startsWith(it.to) && 'is-active')}
                aria-label={collapsed ? [it.label, counter?.label].filter(Boolean).join(', ') : undefined}
            >
                <it.icon className='k-icon' />
                {!collapsed && it.label}
                {counter &&
                    (collapsed ? (
                        <span
                            aria-hidden
                            className={cn('k-dot k-nav__dot', counter.tone === 'warn' ? 'k-dot--warn' : 'k-dot--draft')}
                        />
                    ) : counter.n == null ? (
                        <span
                            className='k-nav__mark'
                            aria-label={counter.label}
                        />
                    ) : (
                        <span
                            className={`k-nav__count k-nav__count--${counter.tone}`}
                            aria-label={counter.label}
                        >
                            {counter.n}
                        </span>
                    ))}
            </Link>
        )
        return collapsed ? (
            <Hint
                key={it.to}
                content={it.label}
                side='right'
            >
                {link}
            </Hint>
        ) : (
            link
        )
    }
    return (
        <aside className={cn('k-sidebar', collapsed && 'k-sidebar--collapsed')}>
            <div className='k-sidebar__top'>
                {collapsed ? (
                    <span className='k-brand'>
                        <span className='k-brand__mark' />
                    </span>
                ) : (
                    <Logo version={version} />
                )}
                <Hint
                    content={collapsed ? en.nav.expand : en.nav.collapse}
                    side='right'
                >
                    <Button
                        variant='ghost'
                        size='sm'
                        icon
                        aria-label={collapsed ? en.nav.expand : en.nav.collapse}
                        onClick={onToggle}
                    >
                        <PanelLeft className='k-icon k-icon--sm' />
                    </Button>
                </Hint>
            </div>
            <nav
                aria-label={en.nav.label}
                className='flex flex-1 flex-col gap-6'
            >
                <Group
                    label={en.nav.network}
                    shown={!collapsed}
                >
                    {NETWORK.map(item)}
                </Group>
                <Group
                    label={en.nav.draft}
                    shown={!collapsed}
                >
                    {DRAFT.map(item)}
                </Group>
                <div className='k-nav mt-auto'>{item(SETTINGS)}</div>
            </nav>
        </aside>
    )
}

function Group({label, shown, children}: {label: string; shown: boolean; children: ReactNode}) {
    return (
        <div
            role='group'
            aria-label={label}
            className='k-nav'
        >
            {shown && (
                <span
                    aria-hidden
                    className='k-nav__label'
                >
                    {label}
                </span>
            )}
            {children}
        </div>
    )
}

function TopBar({onLocked}: {onLocked: () => void}) {
    const {pill} = useDraft()
    return (
        <header className='k-topbar'>
            <Crumbs />
            <div className='ml-auto flex items-center gap-4'>
                {pill && <DraftPill pill={pill} />}
                <div className='k-topbar__tools'>
                    <LockButton onLocked={onLocked} />
                    <AccountMenu />
                </div>
            </div>
        </header>
    )
}

/** Where the page sits: its section, and under it the machine or the settings section. */
function Crumbs() {
    const pathname = useRouterState({select: (state) => state.location.pathname})
    const [first, second] = pathname.split('/').filter(Boolean)
    const section = [...NETWORK, ...DRAFT, SETTINGS].find((it) => it.to === `/${first}`)
    const cdn = useQuery({...cdnsQuery, enabled: first === 'cdns' && !!second}).data?.find((c) => c.id === second)
    // A cover app by its product on its host (shownName): its roster name is never shown.
    const named = second && decodeURIComponent(second)
    const machine = useQuery({...machinesQuery, enabled: first === 'machines' && !!second}).data?.find(
        (m) => m.name === named,
    )
    const sub =
        second &&
        (first === 'machines'
            ? machine
                ? shownName(machine)
                : named
            : first === 'cdns'
              ? cdn && cdnLabel(cdn)
              : SUBSECTIONS[second])
    const title = section?.label ?? (first === 'start' ? en.start.title : null)
    if (!title) return null
    return (
        <nav
            className='k-crumbs'
            aria-label={en.nav.breadcrumb}
        >
            {sub && section ? (
                <>
                    <Link
                        to={section.to}
                        className='text-inherit hover:text-(--mz-text)'
                    >
                        {title}
                    </Link>
                    <ChevronRight className='k-icon k-icon--sm' />
                    <span aria-current='page'>{sub}</span>
                </>
            ) : (
                <span aria-current='page'>{title}</span>
            )}
        </nav>
    )
}

/** One pill, four states: the last Publish as a fact, the draft's changes, the draft blocked, a rollout going out. */
function DraftPill({pill}: {pill: Pill}) {
    const t = en.draftPill
    if (pill.kind === 'published')
        return <span className='k-draft-pill k-draft-pill--quiet'>{t.published(pill.revision, ago(pill.at))}</span>
    if (pill.kind === 'publishing')
        return (
            <Link
                to='/apply'
                className='k-draft-pill'
            >
                <span className='k-spin' />
                {t.publishing(pill.done, pill.of)}
            </Link>
        )
    return (
        <Link
            to='/apply'
            className={cn('k-draft-pill', pill.blocked && 'k-draft-pill--warn')}
        >
            <span className='k-dot' />
            {t.draft(pill.count)}
            <span className='k-sep'>·</span>
            <span className='k-draft-pill__go'>{pill.blocked ? t.blocked : t.publish}</span>
        </Link>
    )
}

/** Lock asks first: the service exits, and every session with it. */
function LockButton({onLocked}: {onLocked: () => void}) {
    const [asking, setAsking] = useState(false)
    const doLock = useMutation({mutationFn: lock, onSuccess: onLocked, onError: notifyError})
    return (
        <>
            <Hint content={en.nav.lock}>
                <Button
                    variant='ghost'
                    icon
                    aria-label={en.nav.lock}
                    onClick={() => setAsking(true)}
                >
                    <Lock className='k-icon' />
                </Button>
            </Hint>
            <ConfirmDialog
                open={asking}
                onOpenChange={setAsking}
                title={en.lock.title}
                description={en.lock.description}
                confirm={en.lock.confirm}
                icon={Lock}
                onConfirm={() => doLock.mutate()}
            />
        </>
    )
}

/** The account has no name in the manager: the menu names the manager it is signed in to. */
function AccountMenu() {
    const {resolvedTheme, setTheme} = useMorzeTheme()
    const dark = resolvedTheme === 'dark'
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const leave = useMutation({
        mutationFn: signOut,
        onSuccess: async () => {
            queryClient.removeQueries({queryKey: ['auth']})
            await navigate({to: '/sign-in'})
        },
        onError: notifyError,
    })
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant='ghost'
                    icon
                    aria-label={en.nav.account}
                >
                    <UserRound className='k-icon' />
                </Button>
            </DropdownMenuTrigger>
            <MenuContent className='w-62'>
                <MenuLabel>{en.nav.signedIn(window.location.host)}</MenuLabel>
                <MenuItem
                    icon={KeyRound}
                    onSelect={() => void navigate({to: '/settings/login'})}
                >
                    {en.nav.loginFactors}
                </MenuItem>
                <MenuItem
                    icon={dark ? Moon : Sun}
                    hint={dark ? en.nav.dark : en.nav.light}
                    onSelect={(e) => {
                        // In place: the menu stays open on the new theme.
                        e.preventDefault()
                        setTheme(dark ? 'light' : 'dark')
                    }}
                >
                    {en.nav.theme}
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                    icon={LogOut}
                    onSelect={() => leave.mutate()}
                >
                    {en.nav.signOut}
                </MenuItem>
            </MenuContent>
        </DropdownMenu>
    )
}
