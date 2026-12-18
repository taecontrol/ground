import { router } from '@inertiajs/react';
import { send } from '@/lib/api';
import type { Card, CardRevision, CardState, CardValues, NoteRow } from '@/types';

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
export type Edit = { request: string; seen_card: number; change: Change };
type Answer =
    | { reference_in_use: true; current?: never; conflict?: never }
    | {
          reference_in_use?: never;
          states: CardState[];
          current: Card;
          superseded: boolean;
          conflict: CardRevision | null;
      };

export async function saveCard(number: number, edit: Edit) {
    const reply = await send<Answer>('put', `/notes/${number}/card`, edit, {}, AbortSignal.timeout(15000));
    router.clearHistory();
    return reply;
}
