import { NoteTitle } from '@/components/notes/NoteTitle';
import { router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { discardReply, openReply, useFoundReplies } from '@/components/inbox/useReply';
import {
    discardFound,
    release,
    saveFound,
    settleFound,
    useFoundNotes,
    useSession,
    type FoundNote,
} from '@/components/notes/saving';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { copyText } from '@/lib/clipboard';
import type { SharedProps } from '@/types';

interface TextProps {
    title: ReactNode;
    place?: string;
    text: string;
    whole: string;
    status?: ReactNode;
    action: string;
    onOpen: () => Promise<void> | void;
    onDiscard: () => void;
}

function Text({ title, place, text, whole, status, action, onOpen, onDiscard }: TextProps) {
    const { copy } = useLocale();
    const shown = useRef<HTMLParagraphElement>(null);
    const [copied, setCopied] = useState(false);
    const [discarding, setDiscarding] = useState(false);

    return (
        <li className="py-4 text-left first:pt-2 last:pb-0">
            <h3 className="text-[17px] leading-[1.32] font-semibold tracking-[-0.012em]">{title}</h3>
            {place && <p className="mt-0.5 text-[14px] text-sub">{place}</p>}
            {text && (
                <p
                    ref={shown}
                    tabIndex={0}
                    className="mt-1.5 max-h-36 overflow-y-auto text-[15px] leading-[1.5] whitespace-pre-line"
                >
                    {text}
                </p>
            )}
            {status}
            {discarding ? (
                <Choices
                    label={copy.replyDiscard}
                    onConfirm={async () => onDiscard()}
                    onCancel={() => setDiscarding(false)}
                />
            ) : (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Button variant="primary" pendingAnnouncement={copy.saving} onClick={onOpen}>
                        {action}
                    </Button>
                    <Button
                        variant="ghost"
                        aria-live="polite"
                        onClick={async () => setCopied(await copyText(whole, shown.current))}
                    >
                        <Icon name={copied ? 'check' : 'copy'} />
                        {copied ? copy.copied : copy.copy}
                    </Button>
                    <Button variant="ghost" onClick={() => setDiscarding(true)}>
                        {copy.discard}
                    </Button>
                </div>
            )}
        </li>
    );
}

function Note({ note }: { note: FoundNote }) {
    const { copy } = useLocale();
    const { spaces } = usePage<SharedProps>().props;
    const [refused, setRefused] = useState(false);
    const session = useSession(note.opening);
    const here = useRef(true);
    const { title, tags, body } = note.text;

    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    async function open() {
        setRefused(false);
        const number = await saveFound(note);
        if (number === null) {
            setRefused(true);
            return;
        }
        if (here.current) router.visit(`/notes/${number}`);
        else release(note.opening);
        settleFound(note.opening);
    }

    return (
        <Text
            title={<NoteTitle number={note.number} title={title} />}
            place={spaces?.find((space) => space.id === note.space)?.name}
            text={body.trim()}
            whole={[title, tags.join(' · '), body].filter(Boolean).join('\n\n')}
            status={
                (refused || session?.saving === 'retrying') && (
                    <p role="alert" className="mt-2 text-[15px] text-red">
                        {refused ? copy.unsavedRefused : copy.saveRetrying}
                    </p>
                )
            }
            action={copy.saveAndOpen}
            onOpen={open}
            onDiscard={() => discardFound(note.opening)}
        />
    );
}

export function UnsavedText() {
    const { copy } = useLocale();
    const notes = useFoundNotes();
    const replies = useFoundReplies();
    const [listing, setListing] = useState(false);
    const any = notes.length > 0 || replies.length > 0;

    useEffect(() => {
        if (!any) setListing(false);
    }, [any]);

    if (!any) return null;

    return (
        <>
            <div
                role="status"
                className="flex min-h-12 flex-none items-center gap-2.5 border-b border-rule bg-sky py-1 pr-3 pl-6 text-left text-[15px] text-deep max-md:pl-5"
            >
                <Icon name="pencil" className="size-[18px] flex-none text-blue" />
                <span className="min-w-0 flex-1">{copy.unsavedLeft}</span>
                <Button variant="link" aria-haspopup="dialog" onClick={() => setListing(true)}>
                    {copy.unsavedShow}
                </Button>
            </div>
            {listing && (
                <Dialog title={copy.unsavedText} align="start" width="form" onClose={() => setListing(false)}>
                    <ul className="mt-2 divide-y divide-rule">
                        {notes.map((note) => (
                            <Note key={note.opening} note={note} />
                        ))}
                        {replies.map((reply) => (
                            <Text
                                key={`${reply.number}-${reply.start}`}
                                title={fill(copy.unsavedReply, { n: String(reply.number) })}
                                text={reply.text}
                                whole={reply.text}
                                action={copy.openRequest}
                                onOpen={() => openReply(reply)}
                                onDiscard={() => discardReply(reply)}
                            />
                        ))}
                    </ul>
                </Dialog>
            )}
        </>
    );
}
