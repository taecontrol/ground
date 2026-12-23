import { Link } from '@inertiajs/react';
import { lazy, Suspense, useState } from 'react';
import { AgentBadge, fullTime } from '@/components/notes/Attribution';
import { CardAssignee } from '@/components/notes/CardAssignee';
import type { Preview } from '@/components/search/search';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Loading } from '@/components/ui/Loading';
import { Message } from '@/components/ui/Message';
import { useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { useVisiblePoll } from '@/lib/useVisiblePoll';
import type { WorkRow } from './work';

const NoteBody = lazy(() => import('@/components/search/NoteBody'));

export function WorkNote({
    row,
    space,
    close,
    onMissing,
}: {
    row: WorkRow;
    space: string;
    close: () => void;
    onMissing: () => void;
}) {
    const { copy, locale } = useLocale();
    const [note, setNote] = useState<Preview | null>();
    const [attempt, setAttempt] = useState(0);
    useVisiblePoll(
        row.number,
        attempt,
        (signal) => send<Preview>('get', '/note-search/' + row.number, undefined, {}, signal),
        (reply) => {
            if (reply.status === 404 || reply.status === 401) {
                onMissing();
                return false;
            }
            setNote(reply.ok ? reply.body : null);
            return reply.ok;
        },
    );
    return (
        <Dialog
            align="start"
            width="list"
            title={`#${row.number} ${row.title.trim() || copy.untitled}`}
            subtitle={space}
            onClose={close}
        >
            <div className="overflow-auto px-(--inset) pb-10">
                <div className="mb-6 flex flex-wrap items-center gap-2 border-y border-rule py-3 text-[15px]">
                    <CardAssignee assignee={row.assignee} view="note" lostAccess={false} />
                    <span className="ml-2 wrap-anywhere text-sub">{row[locale]}</span>
                    <Link
                        className="ml-auto inline-flex min-h-11 items-center font-medium text-blue hover:underline"
                        href={'/notes/' + row.number}
                    >
                        {copy.openNote}
                    </Link>
                    <span className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 overflow-clip text-[14px] text-sub @min-[720px]:hidden">
                        <span>
                            {copy.workAssignedBy} {row.by.name} <AgentBadge writer={row.by} />
                        </span>
                        <time className="relative" dateTime={row.assigned}>
                            <span aria-hidden="true" className="absolute -left-2">
                                ·
                            </span>
                            {fullTime(row.assigned, locale)}
                        </time>
                    </span>
                    <span className="w-full text-[14px] text-sub @min-[720px]:hidden">
                        {copy.lastChange} · <time dateTime={row.changed}>{fullTime(row.changed, locale)}</time>
                    </span>
                </div>
                {note === null ? (
                    <>
                        <Message problem>{copy.previewFailed}</Message>
                        <Button
                            variant="link"
                            onClick={() => {
                                setNote(undefined);
                                setAttempt((n) => n + 1);
                            }}
                        >
                            {copy.retryCard}
                        </Button>
                    </>
                ) : note ? (
                    <Suspense fallback={<Loading shape="text" />}>
                        <NoteBody note={note} />
                    </Suspense>
                ) : (
                    <Loading shape="text" />
                )}
            </div>
        </Dialog>
    );
}
