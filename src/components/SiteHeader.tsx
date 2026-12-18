import { Menu, X } from 'lucide-react';
import { useState } from 'react';

interface SiteHeaderProps {
  currentPath: string;
  activeRoomCode?: string | null;
  onNavigate: (path: string) => void;
  onOpenCreateRoom: () => void;
}

export function SiteHeader({
  currentPath,
  activeRoomCode,
  onNavigate,
  onOpenCreateRoom,
}: SiteHeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { label: 'Home', path: '/' },
    { label: 'My Dugout', path: activeRoomCode ? `/room/${activeRoomCode}` : '/dugout' },
    { label: 'Explore IPL', path: '/explore' },
    { label: 'Profile', path: '/profile' },
  ];

  const isNavActive = (label: string) => {
    if (label === 'Home') return currentPath === '/';
    if (label === 'My Dugout') {
      return currentPath === '/dugout' || currentPath.startsWith('/room');
    }
    if (label === 'Explore IPL') {
      return ['/explore', '/teams', '/players', '/stats', '/seasons'].some(
        (prefix) => currentPath === prefix || currentPath.startsWith(`${prefix}/`),
      );
    }
    if (label === 'Profile') {
      return currentPath === '/profile' || currentPath === '/feedback';
    }
    return false;
  };

  const handleNav = (path: string) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#23314F] bg-[#080F1D]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleNav('/');
          }}
          className="flex items-baseline gap-2 whitespace-nowrap shrink-0 group"
        >
          <span className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] group-hover:text-[#20D9FF] transition-colors">
            WICKETVERSE
          </span>
        </a>

        {/* Zone 2: Minimal 4-item navigation */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const isActive = isNavActive(item.label);
            return (
              <a
                key={item.label}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.path);
                }}
                className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 py-1 ${
                  isActive
                    ? 'text-[#20D9FF] border-[#20D9FF]'
                    : 'text-[#A3B3C9] border-transparent hover:text-[#F8FAFC] hover:border-[#23314F]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeRoomCode) {
                handleNav(`/room/${activeRoomCode}`);
              } else {
                onOpenCreateRoom();
              }
            }}
            className="rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20D9FF] cursor-pointer"
          >
            {activeRoomCode ? 'Open Dugout' : 'Create Dugout'}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex md:hidden items-center justify-center rounded-lg border border-[#23314F] bg-[#111D32] p-2 text-[#F8FAFC] hover:border-[#168BFF] cursor-pointer"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          className="md:hidden border-t border-[#23314F] bg-[#080F1D] px-4 py-3 space-y-1"
          aria-label="Mobile Navigation"
        >
          {navItems.map((item) => {
            const isActive = isNavActive(item.label);
            return (
              <a
                key={item.label}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.path);
                }}
                className={`block rounded-lg px-3 py-2.5 text-sm font-medium ${
                  isActive
                    ? 'bg-[#192A43] text-[#20D9FF]'
                    : 'text-[#F8FAFC] hover:bg-[#111D32]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      )}
    </header>
  );
}
