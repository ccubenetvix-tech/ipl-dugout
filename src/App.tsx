import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { ExploreIplHub, type ExploreTabKey } from './components/ExploreIplHub.tsx';
import { FeedbackPage } from './components/FeedbackPage.tsx';
import { HomePage } from './components/HomePage.tsx';
import { JoinInvitePage } from './components/JoinInvitePage.tsx';
import { MyDugoutHub } from './components/MyDugoutHub.tsx';
import { PlayingXiBuilder } from './components/PlayingXiBuilder.tsx';
import { ProfilePage } from './components/ProfilePage.tsx';
import { CreateRoomModal, JoinRoomModal } from './components/RoomModals.tsx';
import { RoomWorkspace } from './components/RoomWorkspace.tsx';
import { SiteHeader } from './components/SiteHeader.tsx';
import { apiRequest, normalizeRoomCodeInput, trackAnalyticsEvent } from './lib/api.ts';
import type { RoomInfo, RoomMemberInfo } from './types/ipl.ts';

function normalizePathname(raw: string): string {
  const pathOnly = raw.split('?')[0].split('#')[0] || '/';
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly;
}

function getInitialRoute(): string {
  const pathname = normalizePathname(window.location.pathname || '/');
  const params = new URLSearchParams(window.location.search);
  const queryCode = normalizeRoomCodeInput(
    params.get('join') ?? params.get('room') ?? params.get('code') ?? '',
  );
  if (pathname === '/' && queryCode) {
    return `/join/${queryCode}`;
  }
  return pathname;
}

export default function App() {
  const [path, setPath] = useState(getInitialRoute);
  const [activeRoom, setActiveRoom] = useState<RoomInfo | null>(null);
  const [activeMember, setActiveMember] = useState<RoomMemberInfo | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinPrefillCode, setJoinPrefillCode] = useState('');

  const navigate = useCallback((nextPath: string) => {
    const normalized = normalizePathname(nextPath);
    if (normalized !== normalizePathname(window.location.pathname)) {
      window.history.pushState({}, '', normalized);
    }
    setPath(normalized);
    window.scrollTo({ top: 0 });
  }, []);

  // Listen to browser back/forward
  useEffect(() => {
    const onPop = () => setPath(getInitialRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Redirect bare /join to homepage with Join modal open
  useEffect(() => {
    if (path === '/join' || path === '/invite') {
      setJoinPrefillCode('');
      setJoinOpen(true);
      navigate('/');
    }
  }, [path, navigate]);

  // Restore active room membership from HttpOnly session cookie across page refreshes
  useEffect(() => {
    apiRequest<{ room: RoomInfo | null; member: RoomMemberInfo | null }>('/api/rooms/session')
      .then((res) => {
        if (res.room) setActiveRoom(res.room);
        if (res.member) setActiveMember(res.member);
      })
      .catch(() => {});
  }, []);

  // Track page view (anonymized; respects /admin isolation)
  useEffect(() => {
    if (path.startsWith('/admin')) return;
    trackAnalyticsEvent({
      eventType: 'page_view',
      path,
      roomCode:
        path.startsWith('/room/') || path.startsWith('/rooms/')
          ? normalizeRoomCodeInput(path.split('/')[2] ?? '')
          : undefined,
    });
  }, [path]);

  const handleRoomEntered = (room: RoomInfo, member: RoomMemberInfo) => {
    setActiveRoom(room);
    setActiveMember(member);
    navigate(`/room/${room.code}`);
  };

  // Private Admin Route (/admin)
  if (path === '/admin' || path.startsWith('/admin/')) {
    return <AdminDashboard onNavigateHome={() => navigate('/')} />;
  }

  // Room Workspace (/room/:code or /rooms/:code)
  const roomMatch = path.match(/^\/rooms?\/([A-Za-z0-9-]+)$/);
  if (roomMatch) {
    const code = normalizeRoomCodeInput(roomMatch[1]);
    return (
      <>
        <RoomWorkspace
          roomCode={code}
          onNavigateHome={() => navigate('/')}
          onOpenCreateRoom={() => setCreateOpen(true)}
          onRequireJoin={(c) => {
            setJoinPrefillCode(c);
            navigate(`/join/${c}`);
          }}
        />
        <CreateRoomModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onRoomEntered={handleRoomEntered}
        />
        <JoinRoomModal
          open={joinOpen}
          initialRoomCode={joinPrefillCode}
          onClose={() => setJoinOpen(false)}
          onRoomEntered={handleRoomEntered}
        />
      </>
    );
  }

  // Public Pages Shell
  const teamMatch = path.match(/^\/teams\/([A-Za-z0-9]+)$/);
  const playerMatch = path.match(/^\/players\/([A-Za-z0-9-]+)$/);
  const joinMatch = path.match(/^\/(?:join|invite)\/([A-Za-z0-9-]+)$/);

  const activeLiveRoomCode =
    activeRoom && activeRoom.status !== 'closed' ? activeRoom.code : null;

  const exploreTab: ExploreTabKey | null =
    path === '/explore' || path === '/teams' || Boolean(teamMatch)
      ? 'teams'
      : path === '/players' || Boolean(playerMatch)
        ? 'players'
        : path === '/stats'
          ? 'stats'
          : path === '/seasons'
            ? 'seasons'
            : null;

  const isKnownSubRoute =
    Boolean(exploreTab) ||
    path === '/dugout' ||
    path === '/profile' ||
    path === '/xi-builder' ||
    path === '/feedback' ||
    Boolean(joinMatch);

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC]">
      <SiteHeader
        currentPath={path}
        activeRoomCode={activeLiveRoomCode}
        onNavigate={navigate}
        onOpenCreateRoom={() => setCreateOpen(true)}
      />

      {path === '/' ? (
        <HomePage
          activeRoomCode={activeLiveRoomCode}
          onOpenCreateRoom={() => setCreateOpen(true)}
          onOpenJoinRoom={() => {
            setJoinPrefillCode('');
            setJoinOpen(true);
          }}
          onNavigate={navigate}
        />
      ) : (
        <main className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6 lg:px-8">
          {exploreTab && (
            <ExploreIplHub
              activeTab={exploreTab}
              selectedTeamCode={teamMatch ? teamMatch[1].toUpperCase() : null}
              selectedPlayerSlug={playerMatch ? playerMatch[1] : null}
              onChangeTab={(tab) => {
                if (tab === 'teams') navigate('/teams');
                else if (tab === 'players') navigate('/players');
                else if (tab === 'stats') navigate('/stats');
                else navigate('/seasons');
              }}
              onSelectTeam={(code) => navigate(code ? `/teams/${code}` : '/teams')}
              onSelectPlayer={(slug) => navigate(slug ? `/players/${slug}` : '/players')}
            />
          )}

          {path === '/dugout' && (
            <MyDugoutHub
              activeRoom={activeRoom}
              onOpenCreateRoom={() => setCreateOpen(true)}
              onOpenJoinRoom={() => {
                setJoinPrefillCode('');
                setJoinOpen(true);
              }}
              onNavigate={navigate}
            />
          )}

          {path === '/profile' && (
            <ProfilePage
              activeRoom={activeRoom}
              activeMember={activeMember}
              onNavigate={navigate}
              onOpenCreateRoom={() => setCreateOpen(true)}
              onOpenJoinRoom={() => {
                setJoinPrefillCode('');
                setJoinOpen(true);
              }}
            />
          )}

          {path === '/xi-builder' && (
            <PlayingXiBuilder
              roomCode={activeLiveRoomCode}
              onPromptCreateRoom={() => setCreateOpen(true)}
            />
          )}

          {path === '/feedback' && (
            <FeedbackPage
              activeRoomCode={activeLiveRoomCode}
              onNavigateHome={() => navigate('/')}
            />
          )}

          {joinMatch && (
            <JoinInvitePage
              roomCode={normalizeRoomCodeInput(joinMatch[1])}
              onRoomEntered={handleRoomEntered}
              onNavigateHome={() => navigate('/')}
            />
          )}

          {!isKnownSubRoute && (
            <div className="mx-auto max-w-md py-16 text-center space-y-4">
              <h1 className="font-display text-2xl font-bold text-[#F8FAFC]">Page Not Found</h1>
              <p className="text-sm text-[#A3B3C9]">
                The page you requested does not exist.
              </p>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-semibold text-[#080F1D] cursor-pointer"
              >
                Return Home
              </button>
            </div>
          )}
        </main>
      )}

      <CreateRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onRoomEntered={handleRoomEntered}
      />
      <JoinRoomModal
        open={joinOpen}
        initialRoomCode={joinPrefillCode}
        onClose={() => setJoinOpen(false)}
        onRoomEntered={handleRoomEntered}
      />
    </div>
  );
}
