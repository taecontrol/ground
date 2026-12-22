import { useEffect, useEffectEvent, useState } from 'react';
import { useRunsAsApp } from './install';

export function onMac(): boolean {
    return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

function isHeld(event: KeyboardEvent): boolean {
    return (onMac() ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey;
}

export function keyHint(key: string): { shown: string; spoken: string } {
    return onMac() ? { shown: `⌘ ${key}`, spoken: `Meta+${key}` } : { shown: `Ctrl ${key}`, spoken: `Control+${key}` };
}

export function useAppShortcut(match: (event: KeyboardEvent) => (() => void) | undefined) {
    const installed = useRunsAsApp();
    const matched = useEffectEvent(match);

    useEffect(() => {
        if (!installed) return;
        const press = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || !isHeld(event)) return;
            if (document.querySelector('dialog[open]')) return;
            const act = matched(event);
            if (!act) return;
            event.preventDefault();
            if (!event.repeat) act();
        };
        document.addEventListener('keydown', press);
        return () => document.removeEventListener('keydown', press);
    }, [installed]);
}

export function useModifierHeld(): boolean {
    const installed = useRunsAsApp();
    const [held, setHeld] = useState(false);

    useEffect(() => {
        if (!installed) return;
        const follow = (event: KeyboardEvent) => setHeld(isHeld(event));
        const release = () => setHeld(false);
        document.addEventListener('keydown', follow);
        document.addEventListener('keyup', follow);
        window.addEventListener('blur', release);
        return () => {
            document.removeEventListener('keydown', follow);
            document.removeEventListener('keyup', follow);
            window.removeEventListener('blur', release);
        };
    }, [installed]);

    return held;
}
