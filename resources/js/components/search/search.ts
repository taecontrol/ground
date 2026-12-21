import { useEffect, useRef, useState } from 'react';
import { useVisiblePoll } from '@/lib/useVisiblePoll';
import { send } from '@/lib/api';
import type { Assignee, CardState, NoteCitation } from '@/types';

const SEARCH_DEBOUNCE_MS = 150;

export interface Filters {
    space?: string;
    state?: string;
    tag?: string;
    assignee?: string;
    from?: string;
    to?: string;
    reference?: string;
}

export interface Query extends Filters {
    q: string;
}

export interface Hit {
    number: number;
    title: string;
    finished: boolean;
    space: string;
    tags: string[];
    excerpt: string;
}

export interface Preview extends Omit<Hit, 'excerpt'> {
    body: string;
    citations: NoteCitation[];
}

export interface Results {
    hits: Hit[];
    spaces: Record<string, { name: string; purpose: string | null; states: CardState[] }>;
    tags: string[];
    assignees: Record<string, Assignee>;
}

type Reply = { query: Query; results: Results | null } | { number: number; note: Preview | null; missing: boolean };

async function fetchSearch(request: Query | number, signal: AbortSignal): Promise<Reply> {
    if (typeof request === 'number') {
        const reply = await send<Preview>('get', '/note-search/' + request, undefined, {}, signal);
        return { number: request, note: reply.ok ? reply.body : null, missing: reply.status === 404 };
    }
    const reply = await send<Results>(
        'post',
        '/note-search',
        { ...request, assignee: request.assignee ? Number(request.assignee) : undefined },
        {},
        signal,
        undefined,
        false,
    );
    return { query: request, results: reply.ok ? reply.body : null };
}

export function useSearch(query: Query) {
    const [reading, readNote] = useState<number>();
    const [debounced, setDebounced] = useState(query);
    const previousQ = useRef(query.q);
    useEffect(() => {
        const typing = query.q !== previousQ.current && query.q !== '';
        previousQ.current = query.q;
        if (!typing) {
            setDebounced(query);
            return;
        }
        const timer = window.setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS);
        return () => window.clearTimeout(timer);
    }, [query]);
    const request = reading ?? debounced;
    const [last, setLast] = useState<Reply>();
    const [attempt, setAttempt] = useState(0);
    useVisiblePoll(
        request,
        attempt,
        (signal) => fetchSearch(request, signal),
        (reply) => {
            setLast(reply);
            return Boolean('note' in reply ? reply.note : reply.results);
        },
    );
    const list = last && 'results' in last ? last : undefined;
    const preview = last && 'note' in last ? last : undefined;
    return {
        reading,
        open: (number: number) => {
            setLast(undefined);
            readNote(number);
        },
        back: () => readNote(undefined),
        data: list?.query === query ? list.results : undefined,
        choices: list?.results,
        preview,
        retry: () => {
            setLast(undefined);
            setDebounced(query);
            setAttempt((previous) => previous + 1);
        },
    };
}

export function fold(value: string) {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
