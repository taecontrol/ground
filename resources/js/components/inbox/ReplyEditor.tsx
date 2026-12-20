import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { AgentBadge } from '@/components/notes/Attribution';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { fieldProblemInside } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { Assignee as Sender } from '@/types';
import type { ReplyEditor } from './useReply';
type Props = ReplyEditor;
const LIMIT = 1000;
const wide = '(min-width: 1090px)';
function subscribe(notify: () => void) {
    const media = window.matchMedia(wide);
    media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
}

export function useWide() {
    return useSyncExternalStore(subscribe, () => window.matchMedia(wide).matches);
}

function focusTrigger() {
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-reply]')?.focus());
}

function focusDraft() {
    requestAnimationFrame(() => {
        const field = document.querySelector<HTMLTextAreaElement>('[data-draft]');
        field?.focus();
        field?.setSelectionRange(field.value.length, field.value.length);
    });
}

function difference(before: string, after: string) {
    const a = before.split(/(\s+)/);
    const b = after.split(/(\s+)/);
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    return {
        head: a.slice(0, start).join(''),
        removed: a.slice(start, a.length - end).join(''),
        added: b.slice(start, b.length - end).join(''),
        tail: a.slice(a.length - end).join(''),
    };
}

function Sender({ sender, size = 38 }: { sender: Sender; size?: 30 | 38 }) {
    return <MemberAvatar member={{ ...sender, agent: sender.kind === 'agent' }} size={size} />;
}

export function Trigger({ p }: { p: Props }) {
    const { copy } = useLocale();
    const { draft, composing, row } = p;
    return (
        <Button
            variant="outline"
            data-reply=""
            aria-expanded={composing}
            className={cn(
                'mt-3 flex min-h-11 w-full min-w-0 items-center justify-start gap-2.5 rounded-field border bg-white px-3.5 text-left text-[16px] font-normal text-sub hover:border-blue',
                composing ? 'border-blue text-ink' : 'border-edge',
            )}
            onClick={() => {
                if (composing) focusDraft();
                else p.start();
            }}
        >
            <Icon name="pencil" className="size-4 flex-none text-blue" />
            {draft ? (
                <>
                    <span className="min-w-0 flex-1 truncate text-ink">{draft}</span>
                    <span className="flex-none text-[13px] font-semibold text-blue">{copy.replyDraft}</span>
                </>
            ) : (
                <span className="truncate">{fill(copy.replyTo, { name: row.sender.name })}</span>
            )}
        </Button>
    );
}

export function ReadOnly() {
    const { copy } = useLocale();
    return (
        <p className="mt-3 flex items-center gap-2 text-[14px] text-sub">
            <Icon name="eye" className="size-4 flex-none" />
            {copy.replyReadOnly}
        </p>
    );
}

function Proposal({ p }: { p: Props }) {
    const { copy } = useLocale();
    const { row, changed, original } = p;
    const oldProposal = original.proposal;
    const different = oldProposal !== row.proposal;
    const heading = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => {
        if (changed) heading.current?.focus();
    }, [changed, row.revision, p.version]);
    if (changed) {
        const part = difference(oldProposal ?? '', row.proposal ?? '');
        return (
            <section
                aria-labelledby="proposal-changed"
                className="mt-4 rounded-field border border-blue bg-white px-4 py-3.5 motion-safe:animate-[open_200ms_ease-out_both]"
            >
                <h3
                    ref={heading}
                    id="proposal-changed"
                    tabIndex={-1}
                    className="flex items-start gap-2 text-[16px] leading-[1.4] font-semibold text-blue outline-none"
                >
                    <Icon name="info" className="mt-0.5 flex-none" />
                    {different ? copy.replyChangedTitle : p.noteChanged ? copy.replyNoteChanged : copy.replyUpdated}
                </h3>
                {original.message !== row.message && (
                    <p className="mt-3 whitespace-pre-wrap text-sub">
                        {copy.replyBefore} · <del>{original.message}</del>
                    </p>
                )}
                {different ? (
                    <dl className="mt-3 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[16px] leading-[1.5] whitespace-pre-wrap [&_:is(ins,del)]:rounded-[5px] [&_:is(ins,del)]:box-decoration-clone [&_:is(ins,del)]:px-1 [&_:is(ins,del)]:py-px [&_del]:bg-blush [&_del]:text-red [&_ins]:bg-sky [&_ins]:font-semibold [&_ins]:text-deep [&_ins]:decoration-blue [&_ins]:underline-offset-[3px] [&>dt]:pt-px [&>dt]:text-[14px] [&>dt]:font-medium [&>dt]:text-sub">
                        <dt>{copy.replyBefore}</dt>
                        <dd className="text-sub">
                            {oldProposal ? (
                                <>
                                    {part.head}
                                    <del>{part.removed}</del>
                                    {part.tail}
                                </>
                            ) : (
                                copy.replyNoProposal
                            )}
                        </dd>
                        <dt>{copy.replyNow}</dt>
                        <dd>
                            {part.head}
                            {row.proposal ? <ins>{part.added}</ins> : copy.replyNoProposal}
                            {part.tail}
                        </dd>
                    </dl>
                ) : (
                    <p className="mt-2 whitespace-pre-wrap">{row.proposal}</p>
                )}
                {different && (
                    <p className="mt-3 border-t border-rule pt-3 text-[15px] text-ink">{copy.replyRecheck}</p>
                )}
            </section>
        );
    }
    if (!row.proposal || row.proposal === row.message) return null;
    return (
        <div className="mt-4 rounded-field bg-tint px-4 py-3">
            <p className="text-[14px] font-medium text-sub">{copy.replyProposal}</p>
            <p className="mt-0.5 text-[17px] leading-[1.45] whitespace-pre-wrap text-ink">{row.proposal}</p>
        </div>
    );
}

function Composer({ p }: { p: Props }) {
    const { copy, locale } = useLocale();
    const { row, draft, changed, failed } = p;
    const [blank, setBlank] = useState(false);
    const confirm = useRef<HTMLButtonElement>(null);
    const count = Array.from(draft).length;
    const number = (value: number) => value.toLocaleString(locale);
    const problem = blank
        ? copy.replyBlank
        : count > LIMIT
          ? fill(copy.replyTooLong, { count: number(count), limit: number(LIMIT) })
          : null;
    function ready() {
        if (!draft.trim()) setBlank(true);
        if (!draft.trim() || count > LIMIT) {
            focusDraft();
            return false;
        }
        return true;
    }
    function submit() {
        if (p.busy || p.waiting || !ready()) return;
        if (changed) {
            confirm.current?.focus();
            return;
        }
        void p.send();
    }
    return (
        <>
            <div className="flex items-start gap-3">
                <Sender sender={row.sender} />
                <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-[16px] leading-[1.4] font-semibold text-ink">
                        {row.sender.name}
                        <AgentBadge writer={row.sender} />
                    </p>
                    <p className="mt-1 text-[22px] leading-[1.3] font-semibold tracking-[-0.015em] text-pretty whitespace-pre-wrap text-ink max-md:text-[20px]">
                        {row.message ?? copy.inboxAsked}
                    </p>
                </div>
            </div>
            <Proposal p={p} />
            <label htmlFor={`draft-${row.number}`} className="mt-7 mb-2 block font-semibold">
                {copy.replyYourReply}
            </label>
            <textarea
                id={`draft-${row.number}`}
                data-draft=""
                value={draft}
                readOnly={p.busy}
                rows={4}
                aria-invalid={!!problem || undefined}
                aria-describedby={`draft-help-${row.number}`}
                className="block [field-sizing:content] max-h-[40dvh] min-h-[120px] w-full resize-none rounded-field border border-sub px-3.5 py-[11px] text-[17px] leading-[1.5] caret-blue focus:outline-[3px] focus:outline-offset-2 focus:outline-blue aria-invalid:border-red"
                onChange={(event) => {
                    setBlank(false);
                    p.edit(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                        event.preventDefault();
                        submit();
                    }
                }}
            />
            {problem ? (
                <p id={`draft-help-${row.number}`} role="alert" className={fieldProblemInside}>
                    <span>{problem}</span>
                </p>
            ) : (
                <p id={`draft-help-${row.number}`} className="mt-2 flex gap-4 text-[14px] leading-[1.45] text-sub">
                    <span className="min-w-0 flex-1 text-pretty">{copy.replyVisible}</span>
                    {count > LIMIT - 100 && (
                        <span className="flex-none tabular-nums">
                            {number(count)}/{number(LIMIT)}
                        </span>
                    )}
                </p>
            )}
            {p.waiting && <p role="status">{copy.replyWaiting}</p>}
            {failed && (
                <Message problem className="mt-4 text-[15px]">
                    {copy.replyFailed}
                </Message>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
                {changed ? (
                    <Button
                        ref={confirm}
                        variant="primary"
                        className="max-[1090px]:w-full"
                        disabled={p.busy || p.waiting}
                        onClick={() => ready() && p.send()}
                    >
                        <Icon name="check" />
                        {p.original.proposal !== row.proposal ? copy.replyConfirm : copy.replyAgain}
                    </Button>
                ) : (
                    <Button
                        variant="primary"
                        className="max-[1090px]:w-full"
                        disabled={p.busy || p.waiting}
                        aria-keyshortcuts="Control+Enter"
                        onClick={submit}
                    >
                        {failed && <Icon name="retry" />}
                        {failed ? copy.replyRetry : copy.replySend}
                    </Button>
                )}
                {draft && !p.busy && (
                    <Button
                        variant="ghost"
                        className="ml-auto"
                        onClick={() => {
                            p.cancel(true);
                            focusTrigger();
                        }}
                    >
                        <Icon name="trash" />
                        {copy.replyDiscard}
                    </Button>
                )}
            </div>
        </>
    );
}

export function Workspace({ p, note }: { p: Props; note: ReactNode }) {
    const { copy } = useLocale();
    const large = useWide();
    const dialog = useRef<HTMLDialogElement>(null);
    const { row } = p;
    const title = fill(copy.replyTitle, { name: row.sender.name });
    function close() {
        p.cancel();
        focusTrigger();
    }
    function escape(event: KeyboardEvent) {
        if (event.key === 'Escape' && !event.defaultPrevented) {
            event.stopPropagation();
            event.preventDefault();
            close();
        }
    }
    useLayoutEffect(() => {
        if (!large) dialog.current?.showModal();
        if (!p.changed) focusDraft();
    }, [large, p.changed]);
    const where = (
        <span className="flex min-w-0 items-center gap-2 text-[14px] font-medium text-sub">
            <span className="truncate">{row.space}</span>
            <span aria-hidden>·</span>
            <span className="flex-none">{fill(copy.noteNumber, { n: String(row.number) })}</span>
        </span>
    );
    const disclosure = (
        <details open={p.noteChanged || undefined} className="group/note border-t border-rule">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-6 font-semibold hover:bg-tint max-[1090px]:px-5 [&::-webkit-details-marker]:hidden">
                <Icon name="expand" className="group-open/note:rotate-180 motion-safe:transition-transform" />
                {copy.replyShowNote}
                <span className="truncate font-normal text-sub">{row.title}</span>
            </summary>
            <div className="[&>article>header]:hidden">{note}</div>
        </details>
    );
    if (!large)
        return (
            <dialog
                ref={dialog}
                aria-labelledby={`reply-title-${row.number}`}
                className="m-0 hidden h-dvh max-h-none w-full max-w-none flex-col border-0 bg-white p-0 text-ink backdrop:bg-night/40 open:flex motion-safe:animate-[open_200ms_ease-out_both]"
                onCancel={(event) => {
                    event.preventDefault();
                    close();
                }}
                onKeyDown={escape}
            >
                <header className="flex min-h-14 flex-none items-center gap-1 border-b border-rule pr-5 pl-2">
                    <IconButton icon="back" label={copy.replyClose} className="size-11" onClick={close} />
                    <div className="min-w-0">
                        <h2 id={`reply-title-${row.number}`} className="text-[16px] leading-tight font-semibold">
                            {title}
                        </h2>
                        {where}
                    </div>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    <div className="px-5 pt-5 pb-8 wrap-anywhere">
                        <Composer p={p} />
                    </div>
                    {disclosure}
                </div>
            </dialog>
        );
    if (p.place === 'note')
        return (
            <section
                aria-labelledby={`reply-title-${row.number}`}
                className="mt-5 rounded-field border border-edge motion-safe:animate-[open_200ms_ease-out_both]"
                onKeyDown={escape}
            >
                <header className="flex min-h-14 items-center gap-3 border-b border-rule pr-2 pl-5">
                    <h3 id={`reply-title-${row.number}`} className="text-[16px] font-semibold">
                        {title}
                    </h3>
                    <IconButton icon="close" label={copy.replyClose} className="ml-auto size-10" onClick={close} />
                </header>
                <div className="px-5 pt-5 pb-5">
                    <Composer p={p} />
                </div>
            </section>
        );
    return (
        <section
            aria-labelledby={`reply-title-${row.number}`}
            className="@container flex min-w-0 flex-1 flex-col motion-safe:animate-[dock_180ms_ease-out_both]"
            onKeyDown={escape}
        >
            <header className="flex min-h-16 flex-none items-center gap-4 border-b border-rule pr-3 pl-6">
                <h2 id={`reply-title-${row.number}`} className="truncate text-[16px] font-semibold">
                    {title}
                </h2>
                {where}
                <IconButton icon="close" label={copy.replyClose} className="ml-auto size-10" onClick={close} />
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto max-w-[720px] px-11 pt-8 pb-12 wrap-anywhere @max-[580px]:px-6">
                    <Composer p={p} />
                </div>
                {disclosure}
            </div>
        </section>
    );
}
