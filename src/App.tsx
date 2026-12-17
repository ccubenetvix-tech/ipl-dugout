import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { FeedbackPage } from './components/FeedbackPage.tsx';
import { HomePage } from './components/HomePage.tsx';
import { JoinInvitePage } from './components/JoinInvitePage.tsx';
import { PlayersExplorer } from './components/PlayersExplorer.tsx';
import { PlayingXiBuilder } from './components/PlayingXiBuilder.tsx';
import { CreateRoomModal, JoinRoomModal } from './components/RoomModals.tsx';
import { RoomWorkspace } from './components/RoomWorkspace.tsx';
import { SiteHeader } from './components/SiteHeader.tsx';
import { StatsExplorer } from './components/StatsExplorer.tsx';
import { TeamsExplorer } from './components/TeamsExplorer.tsx';
import { apiRequest, trackAnalyticsEvent } from './lib/api.ts';
import type { RoomInfo, RoomMemberInfo } from './types/ipl.ts';

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname || '/');
  const [activeRoom, setActiveRoom] = useState<RoomInfo | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinPrefillCode, setJoinPrefillCode] = useState('');

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0 });
  }, []);

  // Listen to browser back/forward
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Restore active room membership from HttpOnly session cookie across page refreshes
  useEffect(() => {
    apiRequest<{ room: RoomInfo | null; member: RoomMemberInfo | null }>('/api/rooms/session')
      .then((res) => {
        if (res.room) setActiveRoom(res.room);
      })
      .catch(() => {});
  }, []);

  // Track page view (anonymized; respects /admin isolation)
  useEffect(() => {
    if (path.startsWith('/admin')) return;
    trackAnalyticsEvent({
      eventType: 'page_view',
      path,
      roomCode: path.startsWith('/room/') ? path.split('/')[2] : undefined,
    });
  }, [path]);

  const handleRoomEntered = (room: RoomInfo, _member: RoomMemberInfo) => {
    setActiveRoom(room);
    navigate(`/room/${room.code}`);
  };

  // Private Admin Route (/admin)
  if (path === '/admin' || path.startsWith('/admin/')) {
    return <AdminDashboard onNavigateHome={() => navigate('/')} />;
  }

  // Room Workspace (/room/:code)
  if (path.startsWith('/room/')) {
    const code = (path.split('/')[2] ?? '').toUpperCase();
    return (
      <>
        <RoomWorkspace
          roomCode={code}
          onNavigateHome={() => navigate('/')}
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
  const joinMatch = path.match(/^\/join\/([A-Za-z0-9]+)$/);

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC]">
      <SiteHeader
        currentPath={path}
        activeRoomCode={activeRoom?.code}
        onNavigate={navigate}
        onOpenCreateRoom={() => setCreateOpen(true)}
      />

      {path === '/' ? (
        <HomePage
          activeRoomCode={activeRoom?.code}
          onOpenCreateRoom={() => setCreateOpen(true)}
          onOpenJoinRoom={() => {
            setJoinPrefillCode('');
            setJoinOpen(true);
          }}
          onNavigate={navigate}
        />
      ) : (
        <main className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6 lg:px-8">
          {(path === '/teams' || teamMatch) && (
            <TeamsExplorer
              selectedTeamCode={teamMatch ? teamMatch[1].toUpperCase() : null}
              onSelectTeam={(code) => navigate(code ? `/teams/${code}` : '/teams')}
              onSelectPlayer={(slug) => navigate(`/players/${slug}`)}
            />
          )}

          {(path === '/players' || playerMatch) && (
            <PlayersExplorer
              selectedPlayerSlug={playerMatch ? playerMatch[1] : null}
              onSelectPlayer={(slug) => navigate(slug ? `/players/${slug}` : '/players')}
            />
          )}

          {path === '/stats' && (
            <StatsExplorer onSelectPlayer={(slug) => navigate(`/players/${slug}`)} />
          )}

          {path === '/xi-builder' && (
            <PlayingXiBuilder
              roomCode={activeRoom?.code}
              onPromptCreateRoom={() => setCreateOpen(true)}
            />
          )}

          {path === '/feedback' && (
            <FeedbackPage
              activeRoomCode={activeRoom?.code}
              onNavigateHome={() => navigate('/')}
            />
          )}

          {joinMatch && (
            <JoinInvitePage
              roomCode={joinMatch[1].toUpperCase()}
              onRoomEntered={handleRoomEntered}
              onNavigateHome={() => navigate('/')}
            />
          )}

          {path !== '/teams' &&
            !teamMatch &&
            path !== '/players' &&
            !playerMatch &&
            path !== '/stats' &&
            path !== '/xi-builder' &&
            path !== '/feedback' &&
            !joinMatch && (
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
