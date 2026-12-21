import { useLayoutEffect } from 'react';

export function matchSystemBars() {
    let bars = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!bars) {
        bars = document.createElement('meta');
        bars.name = 'theme-color';
        document.head.append(bars);
    }
    bars.content = getComputedStyle(document.documentElement).backgroundColor;
}

export function useSystemBars() {
    useLayoutEffect(() => {
        const dark = window.matchMedia('(prefers-color-scheme: dark)');
        matchSystemBars();
        dark.addEventListener('change', matchSystemBars);
        return () => dark.removeEventListener('change', matchSystemBars);
    }, []);
}
