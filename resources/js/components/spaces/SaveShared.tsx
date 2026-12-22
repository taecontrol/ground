import { router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { noteFrom } from '@/components/notes/literal';
import { add, useShelf } from '@/components/notes/uploads';
import { discardFound, release, saveFound, useSession, uuid } from '@/components/notes/saving';
import { Button } from '@/components/ui/Button';
import { emptyStateText, PaneEmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { useLocale } from '@/i18n/locale';
import { forgetShared, rememberSaved, takeShared, type Shared } from '@/lib/shared';
import type { SharedProps } from '@/types';
import { spaceRow, SpaceRowText } from './SpaceRow';

export function SaveShared() {
    const { copy } = useLocale();
    const spaces = usePage<SharedProps>().props.spaces ?? [];
    const [shared, setShared] = useState<Shared | null | undefined>();
    const [opening] = useState(uuid);
    const [chosen, choose] = useState<string | null>(null);
    const [refused, setRefused] = useState(false);
    useShelf(null);
    const retrying = useSession(opening)?.saving === 'retrying';

    useEffect(() => {
        let current = true;
        void takeShared().then((found) => {
            if (current) setShared(found);
        });
        return () => {
            current = false;
            forgetShared();
            discardFound(opening);
        };
    }, [opening]);

    async function save(space: string, content: Shared) {
        choose(space);
        setRefused(false);
        const { title, body } = noteFrom(content);
        const text = { title, body, tags: [] };
        const number = await saveFound({ opening, space, number: null, seen: 0, sending: null, text });
        if (number === null) {
            choose(null);
            setRefused(true);
            return;
        }
        release(opening);
        await rememberSaved(number, content.files);
        open(number, content.files, () => setShared({ ...content, note: number }));
    }

    function open(number: number, files: File[], onFinish?: () => void) {
        router.visit(`/notes/${number}`, {
            fresh: true,
            replace: true,
            onSuccess: () => add(number, files, false),
            onFinish,
        });
    }

    if (shared === undefined) return null;
    if (shared?.note) {
        const { note, files } = shared;
        return (
            <PaneEmptyState title={copy.shareSaved} sheets={1}>
                {files.length > 0 && (
                    <ul className="mt-3 space-y-1">
                        {files.map((file, index) => (
                            <li key={index} className="flex items-center justify-center gap-2 text-[15px]">
                                <Icon name="clip" className="size-4 flex-none text-sub" />
                                <span className="min-w-0 truncate">{file.name}</span>
                                <span className="flex-none text-sub">{copy.fileWaiting}</span>
                            </li>
                        ))}
                    </ul>
                )}
                <Button variant="primary" className="mt-6 touch-target:mt-6" onClick={() => open(note, files)}>
                    {copy.openNote}
                </Button>
            </PaneEmptyState>
        );
    }
    if (shared === null || spaces.length === 0) {
        return (
            <PaneEmptyState title={shared === null ? copy.nothingShared : copy.shareNoSpace} sheets={1}>
                <p className={emptyStateText}>{shared === null ? copy.nothingSharedHow : copy.shareNoSpaceHow}</p>
                <Button variant="primary" className="mt-6 touch-target:mt-6" href={shared === null ? '/' : '/spaces'}>
                    {shared === null ? copy.inbox : copy.browseSpaces}
                </Button>
            </PaneEmptyState>
        );
    }

    return (
        <div className="min-h-0 flex-1 overflow-y-auto">
            <section className="mx-auto flex w-full max-w-[684px] flex-col px-7 py-5 max-md:px-4 max-md:py-3">
                <header className="flex items-center justify-between gap-3">
                    <h1 className="outline-none max-md:text-[24px]">{copy.shareTitle}</h1>
                    <IconButton icon="close" label={copy.cancel} href="/" className="max-md:size-11" />
                </header>
                <div className="mt-3 rounded-field bg-tint px-4 py-3.5 text-left">
                    {shared.title && (
                        <p className="line-clamp-2 text-[17px] font-semibold wrap-anywhere">{shared.title}</p>
                    )}
                    {shared.text && (
                        <p className="line-clamp-4 text-[15px] leading-[1.5] wrap-anywhere whitespace-pre-line">
                            {shared.text}
                        </p>
                    )}
                    {shared.files.length > 0 && (
                        <ul className="mt-1.5 space-y-1 first:mt-0">
                            {shared.files.map((file, index) => (
                                <li key={index} className="flex items-center gap-2 text-[15px]">
                                    <Icon name="clip" className="size-4 flex-none text-sub" />
                                    <span className="min-w-0 truncate">{file.name}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                {(refused || retrying) && (
                    <Message problem className="mt-4">
                        {refused ? copy.shareRefused : copy.saveRetrying}
                    </Message>
                )}
                <h2 id="share-where" className="mt-6 text-[15px] font-bold text-sub">
                    {copy.shareWhere}
                </h2>
                <ul className="mt-1.5 divide-y divide-rule/65" aria-labelledby="share-where">
                    {spaces.map((space) => (
                        <li key={space.id}>
                            <button
                                type="button"
                                className={spaceRow}
                                disabled={chosen !== null}
                                onClick={() => save(space.id, shared)}
                            >
                                <SpaceRowText space={space} status={chosen === space.id ? copy.saving : null} />
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
