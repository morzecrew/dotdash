import {
    Badge,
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
import {useMutation, useQueryClient} from '@tanstack/react-query'
import {getRouteApi, Link, Outlet, useNavigate, useRouterState} from '@tanstack/react-router'
import {
    FilePenLine,
    Lock,
    LogOut,
    Moon,
    Network,
    Server,
    Settings,
    Smartphone,
    Sun,
    type LucideIcon,
} from 'lucide-react'
import {useState} from 'react'

import {signOut} from '@/features/auth/api'
import {notifyError} from '@/features/auth/StepUp'
import {lock} from '@/features/vault/api'
import {LockedScreen} from '@/features/vault/LockedScreen'
import {en} from '@/shared/i18n/en'
import {Logo} from '@/shared/ui/Logo'

type Item = {to: '/machines' | '/topology' | '/settings'; label: string; icon: LucideIcon}

const NETWORK: Item[] = [
    {to: '/machines', label: en.nav.machines, icon: Server},
    {to: '/topology', label: en.nav.topology, icon: Network},
]
/** Phase 3's screens: here so the shape of the app shows, not yet a way anywhere. */
const SOON = [
    {label: en.nav.devices, icon: Smartphone},
    {label: en.nav.apply, icon: FilePenLine},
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
        <SidebarProvider>
            <Sidebar collapsible='icon'>
                <SidebarHeader>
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
                                items={NETWORK}
                                pathname={pathname}
                            />
                        </SidebarGroup>
                        <SidebarGroup>
                            <SidebarGroupLabel>{en.nav.draft}</SidebarGroupLabel>
                            <SidebarMenu>
                                {SOON.map((item) => (
                                    <SidebarMenuItem key={item.label}>
                                        <SidebarMenuButton
                                            disabled
                                            aria-disabled
                                            tooltip={`${item.label} · ${en.nav.soon}`}
                                        >
                                            <item.icon />
                                            <span>{item.label}</span>
                                        </SidebarMenuButton>
                                        <SidebarMenuBadge>
                                            <Badge
                                                variant='outline'
                                                className='mz-sidebar-hide-collapsed'
                                            >
                                                {en.nav.soon}
                                            </Badge>
                                        </SidebarMenuBadge>
                                    </SidebarMenuItem>
                                ))}
                            </SidebarMenu>
                        </SidebarGroup>
                        <SidebarGroup className='mt-auto'>
                            <Menu
                                items={[SETTINGS]}
                                pathname={pathname}
                            />
                        </SidebarGroup>
                    </nav>
                </SidebarContent>
                <SidebarFooter>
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
    )
}

function Menu({items, pathname}: {items: Item[]; pathname: string}) {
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
                </SidebarMenuItem>
            ))}
        </SidebarMenu>
    )
}
