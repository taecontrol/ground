import { useEffect, useRef, useState } from 'react';
import { AgentBadge, clientName, fullTime } from '@/components/notes/Attribution';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { historyOf, type ReplyState, type RequestEvent, type RequestLog } from './useReply';

function sequences(events: RequestEvent[]) {
    const open = new Map<number, RequestEvent[]>();
    const groups: RequestEvent[][] = [];
    for (const event of events) {
        let group = open.get(event.recipient);
        if (!group) {
            group = [];
            groups.push(group);
            open.set(event.recipient, group);
        }
        group.push(event);
        if (!event.active) open.delete(event.recipient);
    }
    return groups.reverse();
}

function Entry({ event, previous }: { event: RequestEvent; previous?: RequestEvent }) {
    const { copy, locale } = useLocale();
    const { by, at, message, proposal, reply } = event;
    const action = {
        requested: copy.replyRequested,
        updated: copy.replyUpdatedAction,
        assigned: copy.replyAssigned,
        unassigned: copy.replyUnassigned,
        processed: copy.replyProcessed,
        completed: copy.replyCompleted,
        replied: copy.replyRepliedBy,
        withdrawn: copy.replyWithdrawn,
        snoozed: copy.replySnoozed,
        saved: copy.replySaved,
    };
    return (
        <li className="flex gap-3 border-b border-rule py-6 last:border-0">
            <MemberAvatar member={{ id: event.author, ...by, agent: by.kind === 'agent' }} />
            <div className="min-w-0 flex-1 wrap-anywhere">
                <p className="flex flex-wrap items-center gap-x-1.5">
                    <strong>{by.name}</strong>
                    <AgentBadge writer={by} />
                    {fill(action[event.action], { person: event.recipient_name })}
                </p>
                <p className="mt-0.5 text-[14px] text-sub">
                    {clientName(by, copy)} · <time dateTime={at}>{fullTime(at, locale)}</time>
                </p>
                {message && message !== previous?.message && (
                    <p className="mt-3 text-[18px] font-semibold whitespace-pre-wrap">{message}</p>
                )}
                {event.active && proposal !== previous?.proposal && (proposal || previous?.proposal) && (
                    <div className="mt-3 rounded-field bg-tint px-4 py-3">
                        <p className="text-[14px] text-sub">{copy.replyProposal}</p>
                        <p className="whitespace-pre-wrap">{proposal ?? copy.replyNoProposal}</p>
                    </div>
                )}
                {reply && (
                    <p className="mt-3 rounded-field bg-sky px-4 py-3 text-[18px] whitespace-pre-wrap">{reply}</p>
                )}
            </div>
        </li>
    );
}

function Timeline({ log, revision }: { log: RequestLog; revision?: number }) {
    const { copy, locale } = useLocale();
    const groups = sequences(log.requests);
    const [index, choose] = useState(() =>
        Math.max(
            0,
            groups.findIndex((g) => g.some((e) => e.recipient === log.person && e.revision === revision)),
        ),
    );
    return (
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] min-[998px]:grid-cols-[clamp(305px,31%,370px)_minmax(0,1fr)] min-[998px]:grid-rows-1">
            <aside className="overflow-auto border-rule p-3 max-[998px]:max-h-[25dvh] max-[998px]:border-b min-[998px]:border-r">
                <h2 className="mx-3 mb-3 text-[22px] font-bold tracking-[-0.02em] max-[998px]:sr-only">
                    {copy.replyRequests}
                </h2>
                {groups.map(([first], i) => (
                    <Button
                        key={first.recipient + '-' + first.revision}
                        variant="plain"
                        aria-current={i === index || undefined}
                        className="block w-full px-3 py-2 text-left wrap-anywhere whitespace-normal aria-current:bg-sky aria-current:text-deep"
                        onClick={() => choose(i)}
                    >
                        <span className="block font-semibold">
                            {fill(copy.replyFor, { person: first.recipient_name })}
                        </span>
                        <span className="text-[14px] font-normal">
                            {first.by.name} · {fullTime(first.at, locale)}
                        </span>
                    </Button>
                ))}
            </aside>
            <div key={index} className="overflow-y-auto px-5 min-[998px]:px-10">
                <ol className="mx-auto max-w-[720px]">
                    {groups[index]?.map((event, i, list) => (
                        <Entry key={event.revision} event={event} previous={list[i - 1]} />
                    ))}
                </ol>
            </div>
        </div>
    );
}

export function RequestHistory({
    number,
    revision,
    receipt = false,
}: {
    number: number;
    revision?: number;
    receipt?: boolean;
}) {
    const { copy } = useLocale();
    const dialog = useRef<HTMLDialogElement>(null);
    const [open, setOpen] = useState(false);
    const [log, setLog] = useState<RequestLog | null>();
    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        void historyOf(number, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])).then((result) => {
            if (!controller.signal.aborted) setLog(result.ok ? result.body : null);
        });
        return () => controller.abort();
    }, [number, open]);
    return (
        <>
            <Button
                variant="link"
                size="sm"
                onClick={() => {
                    setLog(undefined);
                    setOpen(true);
                    dialog.current?.showModal();
                }}
            >
                {receipt ? copy.replySeeHistory : copy.replyRequests}
            </Button>
            <dialog
                ref={dialog}
                aria-label={copy.replyRequestHistory}
                className="m-auto hidden h-full max-h-none w-full max-w-none flex-col border-0 bg-white p-0 text-ink backdrop:bg-night/40 open:flex min-[998px]:h-[90dvh] min-[998px]:w-[90vw] min-[998px]:max-w-[1180px] min-[998px]:rounded-field"
                onKeyDown={(e) => e.stopPropagation()}
                onClose={() => {
                    setOpen(false);
                    setLog(undefined);
                }}
            >
                <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-rule pl-2.5 min-[998px]:min-h-[68px]">
                    <IconButton
                        icon="back"
                        label={copy.back}
                        className="size-11"
                        onClick={() => dialog.current?.close()}
                    />
                    <h2 className="font-bold">{fill(copy.historyOfNote, { n: String(number) })}</h2>
                </header>
                {log ? (
                    <Timeline log={log} revision={revision} />
                ) : log === null ? (
                    <Message problem>{copy.inboxFailed}</Message>
                ) : null}
            </dialog>
        </>
    );
}

export function ReplyStatus({ state }: { state: ReplyState }) {
    const { copy } = useLocale();
    return (
        <>
            {state.receipt && (
                <div role="status" className="flex flex-wrap items-center gap-2 bg-tint px-5 py-2 text-[15px]">
                    <Icon name="check" className="size-4 text-blue" />
                    {copy.replyReplied}
                    <RequestHistory {...state.receipt} receipt />
                </div>
            )}
            {state.closed.map((d) => (
                <div key={d.number + '-' + d.start} className="max-h-60 overflow-auto border-b border-rule p-4">
                    <p role="status" className="text-[15px]">
                        {copy.replyClosed}
                    </p>
                    <textarea
                        className="mt-2 w-full rounded-field border border-edge p-2"
                        aria-label={copy.replyDraft}
                        readOnly
                        value={d.text}
                        onFocus={(e) => e.target.select()}
                    />
                    <Button variant="ghost" onClick={() => state.discard(d)}>
                        {copy.replyDiscard}
                    </Button>
                </div>
            ))}
        </>
    );
}
