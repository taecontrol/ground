import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Stack } from '@/components/brand/Drawings';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Message } from '@/components/ui/Message';
import { RowText } from '@/components/ui/Row';
import { fill, useLocale } from '@/i18n/locale';
import { land, problemOf, reread, send, type Problem } from '@/lib/api';
import { cn } from '@/lib/cn';
import { closeOver, openOver, takeNote } from '@/lib/overlay';
import type { Browsing, FoundSpace } from '@/types';
import { Access } from './Access';

function plain(text: string) {
    return text
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '');
}

export function BrowseDialog({ browsing }: { browsing: Browsing }) {
    const { copy } = useLocale();
    const [query, setQuery] = useState('');
    const [note] = useState(takeNote);
    const [problem, setProblem] = useState<Problem | null>(null);
    const rows = browsing.spaces
        .filter((space) => plain(`${space.name} ${space.purpose ?? ''}`).includes(plain(query)))
        .sort((one, other) => Number(one.on_list) - Number(other.on_list));
    const unseen = browsing.unseen;
    const hidden =
        unseen &&
        (unseen.members_only === 1
            ? copy.oneMembersOnly
            : fill(copy.manyMembersOnly, { n: String(unseen.members_only) }));

    async function join(space: FoundSpace) {
        const reply = await send('post', `/spaces/${space.id}/membership`);
        router.clearHistory();
        if (reply.ok) {
            setProblem((await land(`/spaces/${space.id}`)) ? null : 'unconfirmed');
        } else {
            setProblem(problemOf(reply, await reread()));
        }
    }

    function clear() {
        setQuery('');
        document.getElementById('space-search')?.focus();
    }

    return (
        <Dialog title={copy.browseSpaces} align="start" width="list" onClose={() => closeOver('/')}>
            <div
                className={cn(
                    'mx-(--inset) mb-4 flex flex-none items-center gap-2.5 rounded-field border border-sub px-3.5 text-sub',
                    'focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-blue',
                )}
            >
                <Icon name="find" />
                <input
                    id="space-search"
                    className="h-[46px] min-w-0 flex-1 text-ink outline-none placeholder:text-sub"
                    type="text"
                    aria-label={copy.searchSpaces}
                    placeholder={copy.searchSpaces}
                    autoComplete="off"
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                />
                {query && <IconButton icon="close" label={copy.clearSearch} className="-mr-2" onClick={clear} />}
            </div>
            <div className="min-h-0 flex-auto overflow-y-auto border-t border-rule px-5 max-md:px-3">
                {note && (
                    <p
                        role="status"
                        className="flex items-center gap-2 border-b border-rule px-2 py-3 text-[15px] text-ink"
                    >
                        <Icon name="lock" className="size-[17px] text-sub" />
                        {note}
                    </p>
                )}
                {problem && (
                    <Message problem className="my-3">
                        {copy[problem]}
                    </Message>
                )}
                <ul className="divide-y divide-rule">
                    {rows.map((space) => (
                        <li key={space.id} className="flex items-center gap-3 py-1 text-[15px] max-md:gap-1">
                            <button
                                type="button"
                                className={cn(
                                    'group flex min-h-[70px] min-w-0 flex-1 items-center gap-3 rounded-button px-2 py-2.5',
                                    'text-left leading-[1.38] wrap-anywhere hover:bg-tint focus-visible:-outline-offset-2',
                                    'max-md:flex-col max-md:items-start max-md:gap-1.5 max-md:py-3',
                                )}
                                onClick={() => router.visit(`/spaces/${space.id}`)}
                            >
                                <RowText title={<span className="group-hover:text-blue">{space.name}</span>}>
                                    {space.purpose && (
                                        <span className="text-[14.5px] font-normal text-sub">{space.purpose}</span>
                                    )}
                                </RowText>
                                <span className="flex items-center gap-3 text-[14px] text-sub max-md:text-[13px]">
                                    <span className="flex items-center md:w-[128px]">
                                        <Access visibility={space.visibility} />
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 md:w-11">
                                        <Icon name="people" className="size-[17px]" />
                                        <span aria-hidden="true">{space.people}</span>
                                        <span className="sr-only">
                                            {space.people === 1
                                                ? copy.onePerson
                                                : fill(copy.manyPeople, { n: String(space.people) })}
                                        </span>
                                    </span>
                                </span>
                            </button>
                            <div className="flex w-24 flex-none justify-center pr-2 max-md:w-[84px] max-md:pr-1">
                                {space.on_list ? (
                                    <span className="inline-flex items-center gap-1 text-[14px] font-medium text-sub">
                                        <Icon name="check" className="size-[17px]" />
                                        {copy.joined}
                                    </span>
                                ) : (
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        className="w-full text-blue"
                                        aria-label={fill(copy.joinNamed, { name: space.name })}
                                        pendingAnnouncement={copy.join}
                                        onClick={() => join(space)}
                                    >
                                        {copy.join}
                                    </Button>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
                {rows.length === 0 && (
                    <div
                        className="flex min-h-[190px] flex-col items-center justify-center gap-4 py-6 text-center"
                        role="status"
                    >
                        <Stack layers={1} className="w-24 max-md:w-20" />
                        <p>{browsing.spaces.length > 0 ? copy.noMatches : copy.none}</p>
                        {browsing.spaces.length > 0 ? (
                            <Button variant="link" onClick={clear}>
                                {copy.showAll}
                            </Button>
                        ) : (
                            <Button variant="primary" onClick={() => openOver('/spaces/new')}>
                                <Icon name="add" />
                                {copy.createSpace}
                            </Button>
                        )}
                    </div>
                )}
            </div>
            {(unseen || browsing.has_deleted) && (
                <footer
                    className={cn(
                        'flex flex-none flex-wrap items-center justify-between gap-x-3 border-t border-rule bg-tint',
                        'px-4 py-2 text-[14px] text-sub max-md:px-3',
                    )}
                >
                    {unseen &&
                        (unseen.unattended > 0 ? (
                            <Button
                                size="sm"
                                variant="ghost"
                                className="flex-wrap justify-start gap-1.5 px-2 text-left font-medium hover:bg-hover"
                                onClick={() => openOver('/spaces/unattended')}
                            >
                                <Icon name="lock" className="size-[17px]" />
                                {hidden}
                                <span className="ml-1 inline-flex items-center gap-1 text-blue">
                                    {fill(copy.withNobody, { n: String(unseen.unattended) })}
                                    <Icon name="next" className="size-4" />
                                </span>
                            </Button>
                        ) : (
                            <span className="inline-flex min-h-10 items-center gap-2 px-2">
                                <Icon name="lock" className="size-[17px]" />
                                {hidden}
                            </span>
                        ))}
                    {browsing.has_deleted && (
                        <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto px-2 font-medium hover:bg-hover"
                            onClick={() => openOver('/spaces/deleted')}
                        >
                            <Icon name="trash" />
                            {copy.deletedSpaces}
                        </Button>
                    )}
                </footer>
            )}
        </Dialog>
    );
}
