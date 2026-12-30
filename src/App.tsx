import { useCallback, useEffect, useState } from 'react';
import { PublicBoardPage } from './components/PublicBoardPage.tsx';
import { AdminDashboardPage } from './components/AdminDashboardPage.tsx';

function getRouteFromPath(pathname: string): 'public' | 'admin' {
  return pathname === '/admin' || pathname.startsWith('/admin/') ? 'admin' : 'public';
}

export default function App() {
  const [route, setRoute] = useState<'public' | 'admin'>(() =>
    getRouteFromPath(window.location.pathname)
  );

  useEffect(() => {
    const onPopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((target: '/' | '/admin') => {
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== target) {
      window.history.pushState({}, '', target);
    }
    setRoute(target === '/admin' ? 'admin' : 'public');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (route === 'admin') {
    return <AdminDashboardPage onNavigateHome={() => navigateTo('/')} />;
  }

  return <PublicBoardPage onNavigateAdmin={() => navigateTo('/admin')} />;
}
