import { useSyncExternalStore } from 'react';
import type { CardDraft } from './NewCard';

let drafts: Record<string, CardDraft | null> = {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useCardDraft(person: number | undefined, space: string) {
    const place = `${person}:${space}`;
    const draft = useSyncExternalStore(subscribe, () => drafts[place] ?? null);

    function setDraft(next: CardDraft | null) {
        drafts = { ...drafts, [place]: next };
        listeners.forEach((listener) => listener());
    }

    return [draft, setDraft] as const;
}
