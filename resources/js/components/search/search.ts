import { useEffect, useState } from 'react';
import { send } from '@/lib/api';
import type { Assignee, CardState, NoteCitation } from '@/types';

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
    );
    return { query: request, results: reply.ok ? reply.body : null };
}

export function useSearch(query: Query) {
    const [reading, readNote] = useState<number>();
    const request = reading ?? query;
    const [last, setLast] = useState<Reply>();
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const refresh = () => setAttempt((previous) => previous + 1);
        document.addEventListener('visibilitychange', refresh);
        return () => document.removeEventListener('visibilitychange', refresh);
    }, []);
    useEffect(() => {
        if (document.hidden) return;
        const controller = new AbortController();
        let refresh: number;
        async function read() {
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
            const reply = await fetchSearch(request, signal);
            if (controller.signal.aborted) return;
            setLast(reply);
            if ('note' in reply ? reply.note : reply.results) refresh = window.setTimeout(read, 5000);
        }
        void read();
        return () => {
            controller.abort();
            window.clearTimeout(refresh);
        };
    }, [request, attempt]);
    const list = last && 'results' in last ? last : undefined;
    const preview = last && 'note' in last ? last : undefined;
    return {
        reading,
        open: (number: number) => {
            setLast(undefined);
            readNote(number);
        },
        back: () => readNote(undefined),
        data: list?.query === request ? list.results : undefined,
        choices: list?.results,
        preview,
        retry: () => {
            setLast(undefined);
            setAttempt((previous) => previous + 1);
        },
    };
}

export function fold(value: string) {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
