import { useEffect, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';

const CHANGED = 'thawdesk:navigate';

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(CHANGED, listener);
  };
}

export function go(to: string) {
  history.pushState(null, '', to);
  window.dispatchEvent(new Event(CHANGED));
  window.scrollTo(0, 0);
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} | Thawdesk`; }, [title]);
}

interface LinkProps { to: string; className?: string; current?: boolean; children: ReactNode }

export function Link({ to, className, current, children }: LinkProps) {
  const follow = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(to);
  };
  return <a href={to} className={className} aria-current={current ? 'page' : undefined} onClick={follow}>{children}</a>;
}
