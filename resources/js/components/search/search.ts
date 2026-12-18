import { useEffect, useState } from 'react';
import { send } from '@/lib/api';
import type { CardState, NoteCitation } from '@/types';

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
    assignees: Record<string, string>;
}

export function useSearch<T extends Results | Preview>(request: Query | number) {
    const [last, setLast] = useState<{ request: Query | number; data: T | null }>();
    const [attempt, setAttempt] = useState(0);
    function retry() {
        setLast(undefined);
        setAttempt((previous) => previous + 1);
    }
    useEffect(() => {
        document.addEventListener('visibilitychange', retry);
        return () => document.removeEventListener('visibilitychange', retry);
    }, []);
    useEffect(() => {
        if (document.hidden) return;
        const controller = new AbortController();
        let refresh: number;
        async function read() {
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
            const reply =
                typeof request === 'number'
                    ? await send<T>('get', '/note-search/' + request, undefined, {}, signal)
                    : await send<T>(
                          'post',
                          '/note-search',
                          { ...request, assignee: request.assignee ? Number(request.assignee) : undefined },
                          {},
                          signal,
                      );
            if (controller.signal.aborted) return;
            const data = reply.ok ? reply.body : null;
            setLast({ request, data });
            if (data) refresh = window.setTimeout(read, 5000);
        }
        void read();
        return () => {
            controller.abort();
            window.clearTimeout(refresh);
        };
    }, [request, attempt]);
    return {
        data: last?.request === request ? last.data : undefined,
        choices: last?.data,
        retry,
    };
}

export function fold(value: string) {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
