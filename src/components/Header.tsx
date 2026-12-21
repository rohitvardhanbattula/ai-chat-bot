import { useNavigate } from 'react-router-dom';
import { Building2, Search } from 'lucide-react';
import { openCommandPalette, openLeaderboard, openLibrary } from '@/lib/commands';
import { openAppearance } from '@/lib/appearance';
import { openTour } from './OnboardingTour';
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { authLogout, getStoredUsername } from '@/lib/api';

const Header = () => {
    const navigate = useNavigate();
    const username = getStoredUsername() || 'U';
    // Shown after the user has opened /admin successfully once (the role check is on the server).
    const isAdmin = (() => { try { return localStorage.getItem('isAdmin') === '1'; } catch { return false; } })();

    const handleLogout = async () => {
        // NOTE: previously this only did localStorage.removeItem('token'/'username'),
        // which didn't match the actual storage keys ('refreshToken'/'username')
        // and never called the backend to revoke the refresh token or cleared the
        // in-memory access token. That left the refresh token valid indefinitely
        // and isLoggedIn() still true, so navigating back to "/" after clicking
        // this Logout button silently signed the user back in. Route through the
        // same authLogout() used by the sidebar's Sign Out button instead.
        try { await authLogout(); } catch { /* best-effort */ }
        navigate('/login', { replace: true });
    };

    return (
        <header className="flex justify-between items-center px-6 py-3 short:py-1.5 border-b border-border bg-card shrink-0 h-14 short:h-11">
            <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                <h1 className="text-base font-semibold">Enterprise AI Hub</h1>
            </div>
            <button
                type="button"
                onClick={openCommandPalette}
                data-tour="search"
                className="hidden sm:flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 w-72"
            >
                <Search className="w-3.5 h-3.5" />
                <span className="flex-1 text-left">Search chats or run a command</span>
                <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
            </button>
            <DropdownMenu>
                <DropdownMenuTrigger className="outline-none cursor-pointer">
                    <Avatar className="h-8 w-8">
                        <AvatarFallback className="bg-primary text-primary-foreground text-sm font-semibold">
                            {username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                    </Avatar>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem className="cursor-pointer" onClick={openAppearance}>Appearance</DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={openLibrary}>Snippet library</DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={openLeaderboard}>Model leaderboard</DropdownMenuItem>
                    <DropdownMenuItem className="cursor-pointer" onClick={openTour}>Show the tour</DropdownMenuItem>
                    {isAdmin && <DropdownMenuItem className="cursor-pointer" onClick={() => { window.location.href = '/admin'; }}>Admin dashboard</DropdownMenuItem>}
                    <DropdownMenuItem className="cursor-pointer text-fail" onClick={handleLogout}>
                        Sign out
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </header>
    );
};

export default Header;