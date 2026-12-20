import { router } from '@inertiajs/react';
import { useState } from 'react';
import { refresh } from '@/lib/api';
import type { PersonalRequest, ShownNote } from '@/types';
import { RequestActions } from './RequestActions';
import { returnDate, failure, writeRequest, type Action, type Failure } from './requests';

export function NoteInbox({ number, request, due }: { number: number; request: PersonalRequest; due: string | null }) {
    const [pending, setPending] = useState<Action>();
    const [problem, report] = useState<Failure>();
    async function act(action: Action) {
        if (pending) return;
        setPending(action);
        report(undefined);
        await writeRequest(number, request, action);
        router.clearHistory();
        const fresh = await refresh<{ note: ShownNote | null }>(['space', 'notes', 'note']);
        const current = fresh?.note?.inbox;
        if (current && current.person !== request.person) return window.location.reload();
        report(failure(action, request.revision, current?.today ?? request.today, current ?? undefined));
        setPending(undefined);
    }
    const until = pending
        ? typeof pending === 'object'
            ? returnDate(pending.until, request.today)
            : null
        : request.until;
    return (
        <RequestActions
            source
            active={request.active || !!pending}
            until={until}
            today={request.today}
            due={due}
            busy={!!pending}
            problem={problem?.date && returnDate(problem.date, request.today) === request.until ? undefined : problem}
            act={act}
            dismiss={() => report(undefined)}
        />
    );
}
