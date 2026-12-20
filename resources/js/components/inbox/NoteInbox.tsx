import { Note, RequestText } from './Inbox';
import { useReply } from './useReply';
import { ReplyStatus, RequestHistory } from './RequestHistory';
import { Trigger, ReadOnly, Workspace, useWide } from './ReplyEditor';
import { useState } from 'react';
import { refresh } from '@/lib/api';
import type { PersonalRequest, ShownNote } from '@/types';
import { RequestActions } from './RequestActions';
import { returnDate, failure, writeRequest, type Action, type Failure } from './requests';

export function NoteInbox({ note, request, waiting }: { note: ShownNote; request: PersonalRequest; waiting: boolean }) {
    const { number } = note;
    const due = note.card.value?.due ?? null;
    const row = request.request;
    const large = useWide();
    const reply = useReply(
        request.person,
        row,
        note,
        () => void refresh(['space', 'notes', 'note']),
        undefined,
        waiting,
    );
    const editor = reply.editor;
    const [pending, setPending] = useState<Action>();
    const [problem, report] = useState<Failure>();
    async function act(action: Action) {
        if (pending) return;
        setPending(action);
        report(undefined);
        await writeRequest(number, request, action);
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
        <>
            <ReplyStatus state={reply} />
            {row && (editor || reply.readonly) && !(editor?.composing && large) && (
                <div className="mt-5">
                    <RequestText row={row} today={request.today} person={request.person} detail />
                    <div className="pl-[50px]">
                        {editor ? <Trigger p={editor} /> : <ReadOnly />}
                        <RequestHistory number={number} revision={row.revision} />
                    </div>
                </div>
            )}
            {editor?.composing && row ? (
                <Workspace
                    key={editor.key}
                    p={editor}
                    note={
                        <Note
                            row={row}
                            today={request.today}
                            note={{ ...note, state: note.states.find((s) => s.id === note.card.value?.state) ?? null }}
                        />
                    }
                />
            ) : (
                <RequestActions
                    source
                    active={request.active || !!pending}
                    until={until}
                    today={request.today}
                    due={due}
                    busy={!!pending}
                    problem={
                        problem?.date && returnDate(problem.date, request.today) === request.until ? undefined : problem
                    }
                    act={act}
                    dismiss={() => report(undefined)}
                />
            )}
        </>
    );
}
