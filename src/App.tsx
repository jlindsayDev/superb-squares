import { useCallback, useEffect, useState } from 'react';
import { PublicBoardPage } from './components/PublicBoardPage.tsx';
import { AdminDashboardPage } from './components/AdminDashboardPage.tsx';
import { buildClientPath, getPreviewBoardSlugFromSearch } from './lib/boardClient.ts';
import { normalizeOrgSlug } from './shared/orgs.ts';

function getRouteFromPath(pathname: string): 'public' | 'admin' {
  return pathname === '/admin' || pathname.startsWith('/admin/') ? 'admin' : 'public';
}

export default function App() {
  const [route, setRoute] = useState<'public' | 'admin'>(() =>
    getRouteFromPath(window.location.pathname)
  );
  const [previewBoardSlug, setPreviewBoardSlug] = useState<string | null>(() =>
    getPreviewBoardSlugFromSearch()
  );

  useEffect(() => {
    const onPopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
      setPreviewBoardSlug(getPreviewBoardSlugFromSearch());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback(
    (target: '/' | '/admin') => {
      const nextUrl = buildClientPath(target, previewBoardSlug);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (currentFull !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
      setRoute(target === '/admin' ? 'admin' : 'public');
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [previewBoardSlug]
  );

  const handleSelectPreviewBoard = useCallback((slug: string) => {
    const normalized = normalizeOrgSlug(slug);
    if (!normalized) return;
    const currentPath: '/' | '/admin' = getRouteFromPath(window.location.pathname) === 'admin' ? '/admin' : '/';
    const nextUrl = buildClientPath(currentPath, normalized);
    window.history.pushState({}, '', nextUrl);
    setPreviewBoardSlug(normalized);
  }, []);

  if (route === 'admin') {
    return (
      <AdminDashboardPage
        boardSlug={previewBoardSlug}
        onSelectPreviewBoard={handleSelectPreviewBoard}
        onNavigateHome={() => navigateTo('/')}
      />
    );
  }

  return (
    <PublicBoardPage
      boardSlug={previewBoardSlug}
      onSelectPreviewBoard={handleSelectPreviewBoard}
      onNavigateAdmin={() => navigateTo('/admin')}
    />
  );
}
