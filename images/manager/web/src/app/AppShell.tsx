import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarPanel,
    SidebarProvider,
    SidebarTrigger,
    useMorzeTheme,
    useSidebar,
} from '@morze/ui'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {getRouteApi, Link, Outlet, useNavigate, useRouterState} from '@tanstack/react-router'
import {
    FilePenLine,
    Lock,
    LogOut,
    Moon,
    Network,
    ShieldCheck,
    Rocket,
    Server,
    Settings,
    Smartphone,
    Sun,
    type LucideIcon,
} from 'lucide-react'
import {useState} from 'react'

import {applyQuery} from '@/features/apply/api'
import {signOut} from '@/features/auth/api'
import {notifyError} from '@/features/auth/StepUp'
import {checksQuery, toLookAt} from '@/features/checks/api'
import {published} from '@/features/firstrun/api'
import {machinesQuery} from '@/features/machines/api'
import {lock, Locking} from '@/features/vault/api'
import {LockedScreen} from '@/features/vault/LockedScreen'
import {en} from '@/shared/i18n/en'
import {Logo} from '@/shared/ui/Logo'

type Item = {
    to: '/start' | '/machines' | '/topology' | '/checks' | '/devices' | '/apply' | '/settings'
    label: string
    icon: LucideIcon
}

const START: Item = {to: '/start', label: en.nav.start, icon: Rocket}
const NETWORK: Item[] = [
    {to: '/machines', label: en.nav.machines, icon: Server},
    {to: '/topology', label: en.nav.topology, icon: Network},
    {to: '/checks', label: en.nav.checks, icon: ShieldCheck},
]
const DRAFT: Item[] = [
    {to: '/devices', label: en.nav.devices, icon: Smartphone},
    {to: '/apply', label: en.nav.apply, icon: FilePenLine},
]
const SETTINGS: Item = {to: '/settings', label: en.nav.settings, icon: Settings}

const route = getRouteApi('/_app')

function MobileTrigger() {
    return useSidebar().isMobile ? <SidebarTrigger /> : null
}

export function AppShell() {
    const {version} = route.useRouteContext()
    const pathname = useRouterState({select: (state) => state.location.pathname})
    const {resolvedTheme, setTheme} = useMorzeTheme()
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [locking, setLocking] = useState(false)
    // Whether Publish has something to send: the draft differs from live, or a document would change.
    const preview = useQuery(applyQuery).data
    // Getting started stays in the menu until the first Publish.
    const started = published(useQuery(machinesQuery).data ?? [])
    const drafted =
        !!preview && (preview.edited || preview.machines.some((m) => m.state === 'first' || m.state === 'changed'))
    // Checks failing, and warnings no one set aside.
    const looking = toLookAt(useQuery(checksQuery).data ?? [])
    const doLock = useMutation({mutationFn: lock, onSuccess: () => setLocking(true), onError: notifyError})
    const leave = useMutation({
        mutationFn: signOut,
        onSuccess: async () => {
            queryClient.removeQueries({queryKey: ['auth']})
            await navigate({to: '/sign-in'})
        },
        onError: notifyError,
    })

    // Drawn from this chunk: the service is gone in a moment, and with it every chunk not loaded yet.
    if (locking) return <LockedScreen />

    return (
        <Locking value={() => setLocking(true)}>
            <SidebarProvider>
                <Sidebar collapsible='icon'>
                    {/* Collapsed, the rail is narrower than the mark and the trigger side by side: one above the other. */}
                    <SidebarHeader className='in-data-[state=collapsed]:flex-col'>
                        <Logo version={version} />
                        <SidebarTrigger className='mz-sidebar-push' />
                    </SidebarHeader>
                    <SidebarContent>
                        <nav
                            aria-label={en.nav.label}
                            className='flex flex-1 flex-col'
                        >
                            <SidebarGroup>
                                <SidebarGroupLabel>{en.nav.network}</SidebarGroupLabel>
                                <Menu
                                    items={started ? NETWORK : [START, ...NETWORK]}
                                    pathname={pathname}
                                    counted={{to: '/checks', n: looking}}
                                />
                            </SidebarGroup>
                            <SidebarGroup>
                                <SidebarGroupLabel>{en.nav.draft}</SidebarGroupLabel>
                                <Menu
                                    items={DRAFT}
                                    pathname={pathname}
                                    marked={drafted ? '/apply' : undefined}
                                />
                            </SidebarGroup>
                            <SidebarGroup className='mt-auto'>
                                <Menu
                                    items={[SETTINGS]}
                                    pathname={pathname}
                                />
                            </SidebarGroup>
                        </nav>
                    </SidebarContent>
                    {/* No inset of its own, so its items line up with the menu's above. */}
                    <SidebarFooter className='px-0'>
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    tooltip={en.nav.theme}
                                    onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                                >
                                    {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
                                    <span>{en.nav.theme}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    tooltip={en.nav.signOut}
                                    onClick={() => leave.mutate()}
                                >
                                    <LogOut />
                                    <span>{en.nav.signOut}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    tooltip={en.nav.lock}
                                    onClick={() => doLock.mutate()}
                                >
                                    <Lock />
                                    <span>{en.nav.lock}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarFooter>
                </Sidebar>
                <SidebarInset>
                    <header className='flex h-12 shrink-0 items-center gap-3 px-2 md:hidden'>
                        <MobileTrigger />
                    </header>
                    <SidebarPanel>
                        <Outlet />
                    </SidebarPanel>
                </SidebarInset>
            </SidebarProvider>
        </Locking>
    )
}

/** marked: the entry with something waiting there, as a dot; counted: one with a number to look at. */
function Menu({
    items,
    pathname,
    marked,
    counted,
}: {
    items: Item[]
    pathname: string
    marked?: Item['to']
    counted?: {to: Item['to']; n: number}
}) {
    return (
        <SidebarMenu>
            {items.map((item) => (
                <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                        asChild
                        isActive={pathname.startsWith(item.to)}
                        tooltip={item.label}
                    >
                        <Link to={item.to}>
                            <item.icon />
                            <span>{item.label}</span>
                        </Link>
                    </SidebarMenuButton>
                    {marked === item.to && (
                        <SidebarMenuBadge title={en.nav.drafted}>
                            <span className='inline-block size-2 rounded-full bg-(--mz-warning) ring-3 ring-(--mz-warning)/25' />
                        </SidebarMenuBadge>
                    )}
                    {counted?.to === item.to && counted.n > 0 && (
                        <SidebarMenuBadge
                            title={en.checks.navCount(counted.n)}
                            className='text-(--mz-warning-text) tabular-nums'
                        >
                            {counted.n}
                        </SidebarMenuBadge>
                    )}
                </SidebarMenuItem>
            ))}
        </SidebarMenu>
    )
}
