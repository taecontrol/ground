import { useEffect, useState } from 'react';
import { refresh, send } from '@/lib/api';
import { recall, remember } from '@/lib/seen';
import { useVisiblePoll } from '@/lib/useVisiblePoll';
import type { Assignee, ListedSpace } from '@/types';

export interface WorkRow {
    number: number;
    space: string;
    title: string;
    assignee: Assignee;
    own_agent: boolean;
    category: 'pending' | 'in_progress';
    en: string;
    es: string;
    by: Assignee;
    assigned: string;
    changed: string;
}

export interface Work {
    person: number;
    spaces: ListedSpace[];
    rows: WorkRow[];
}

const CARDS = '/work/cards';

function seen(person: number): Work | undefined {
    const work = recall<Work>(CARDS);
    return work?.person === person ? work : undefined;
}

export function useWork(person: number, initial?: Work, awaited = false) {
    const seeded = initial && initial.person === person ? initial : undefined;
    const [data, setData] = useState<Work | null | undefined>(() => seeded ?? seen(person));
    useEffect(() => {
        if (data) remember(CARDS, data);
    }, [data]);
    const [prev, setPrev] = useState(seeded);
    const [delivered, setDelivered] = useState(seeded !== undefined);
    if (prev !== seeded) {
        setPrev(seeded);
        if (seeded) {
            setData(seeded);
            setDelivered(true);
        }
    }
    const [attempt, setAttempt] = useState(0);
    useVisiblePoll(
        person,
        attempt,
        (signal) => send<Work>('get', CARDS, undefined, {}, signal),
        (reply) => {
            const fresh = reply.ok ? reply.body : null;
            if (reply.status === 401 || (fresh && fresh.person !== person)) {
                window.location.reload();
                return false;
            }
            if (fresh && data) {
                const spaces = new Set(fresh.spaces.map((s) => s.id));
                if (data.spaces.some((s) => !spaces.has(s.id))) void refresh(['spaces']);
            }
            setData(fresh);
            return !!fresh;
        },
        delivered && attempt === 0,
        awaited,
    );
    return {
        data,
        retry: () => {
            void refresh(['spaces']);
            setData(undefined);
            setAttempt((n) => n + 1);
        },
    };
}
