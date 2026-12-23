import { router } from '@inertiajs/react';
import type { Copy } from '@/i18n/en';
import { send } from '@/lib/api';
import type { Card, CardCounts, CardRevision, CardState, CardValues, NoteRow } from '@/types';

export type CardRow = NoteRow & { card: { value: CardValues } };

export function isCard(row: NoteRow): row is CardRow {
    return row.card.value !== null;
}

export type Change =
    | { kind: 'create'; state: number; assignee: number; due: string | null; external_reference: string | null }
    | { kind: 'reference'; external_reference: string }
    | { kind: 'remove' | 'clear_date' }
    | { kind: 'state'; state: number }
    | { kind: 'assignee'; assignee: number }
    | { kind: 'date'; due: string };
export type Edit = {
    request: string;
    seen_card: number;
    change: Change;
    placement?: { movement: string; gap: { previous: number | null; next: number | null } | null };
};
type Answer =
    | { reference_in_use: true; current?: never; conflict?: never }
    | {
          reference_in_use?: never;
          states: CardState[];
          current: Card;
          order?: { number: number; movement: string }[];
          superseded: boolean;
          conflict: CardRevision | null;
      };

export type SavedState = { id: number; states: CardState[] };
type StateChange =
    | { kind: 'delete'; seen: CardState; destination: CardState | null; counts: CardCounts }
    | { kind: 'add'; request: string; name: string; category: CardState['category'] }
    | { kind: 'edit'; seen: CardState; name: string | null; category: CardState['category'] };

export function saveCard(number: number, edit: Edit) {
    return put<Answer>(`/notes/${number}/card`, edit);
}

export function columnCategories(copy: Copy) {
    return { pending: copy.columnPending, in_progress: copy.columnInProgress, finished: copy.columnFinished };
}

export function saveState(space: string, change: StateChange) {
    return put<SavedState>(`/spaces/${space}/states`, { change });
}

export function saveColumns(space: string, seen: number[], order: number[]) {
    return put<never>(`/spaces/${space}/columns`, { seen, order });
}

async function put<T>(url: string, data: unknown) {
    const reply = await send<T>('put', url, data, {}, AbortSignal.timeout(15000));
    router.clearHistory();
    return reply;
}
