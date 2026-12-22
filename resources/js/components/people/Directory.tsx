import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button, pressable } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/cn';
import { AgentBadge } from '@/components/notes/Attribution';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Message } from '@/components/ui/Message';
import { Profile, MemberDialog, type Member, type Action } from './Profile';
import { fill, useLocale } from '@/i18n/locale';
import { change, type Problem } from '@/lib/api';
import { useDetail } from '@/lib/detail';
import { useKeptPlace } from '@/lib/keptPlace';
import type { Listing } from '@/types';

const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();

export function Directory({ listing, community, viewer }: { listing: Listing; community: string; viewer: number }) {
    const { copy, locale } = useLocale();
    const admin = listing.is_admin;
    const title = copy.members;
    const searchLabel = copy.searchMembers;
    const [chosenId, choose] = useState<number | null>(null);
    const { detail, show, hide, drop } = useDetail('member');
    const [action, open] = useState<Action | null>(null);
    const [pending, setPending] = useState<{ rename?: { id: number; name: string } } | null>(null);
    const busy = pending !== null;
    const [problem, report] = useState<Problem | 'linkLost' | null>(null);
    const [query, setQuery] = useState('');
    const owners = new Map(listing.people.map((p) => [p.id, p.name]));
    const members: Member[] = [
        ...listing.people.map((p) => ({ ...p, agent: false as const })),
        ...listing.agents.map((a) => ({
            ...a,
            name: pending?.rename?.id === a.id ? pending.rename.name : a.name,
            agent: true as const,
            owner: owners.get(a.owner_id) ?? '',
        })),
    ];
    members.sort((a, b) => a.name.localeCompare(b.name, locale));
    function openMember(id: number) {
        if (wide) choose(id);
        else show(id);
    }
    function select(m: Member) {
        if (!results.includes(m)) setQuery('');
        openMember(m.id);
    }
    function inspect(member: Member) {
        select(member);
        requestAnimationFrame(() => inspector.current?.focus());
    }
    const naming = action?.kind === 'create' || action?.kind === 'rename';
    async function mutate(
        method: 'post' | 'put' | 'delete',
        url: string,
        data?: { name: string } | { access: string },
    ) {
        if (naming && busy) return;
        const rename =
            action?.kind === 'rename' && data && 'name' in data
                ? { id: action.member.id, name: data.name.trim() }
                : undefined;
        if (naming) setPending({ rename });
        if (rename) {
            setQuery('');
            openMember(rename.id);
            open(null);
        }
        report(null);
        const reply = await change<{ id: number }>(method, url, data);
        if (naming) setPending(null);
        report(reply.problem);
        if (reply.problem === 'actionFailed' && naming && reply.status !== 404) {
            if (rename && action.kind === 'rename') open({ ...action, draft: rename.name });
            return;
        }
        if (action) {
            flushSync(() => {
                open((current) => (current === action ? null : current));
                if (!reply.problem && reply.body?.id) {
                    setQuery('');
                    openMember(reply.body.id);
                }
            });
        }
        if (document.activeElement !== document.body) return;
        if (action?.kind === 'remove' && !reply.problem) {
            (search.current ?? row(0))?.focus();
        } else {
            (inspector.current ?? search.current ?? row(0))?.focus();
        }
    }
    const shell = useRef<HTMLDivElement>(null);
    const search = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const inspector = useRef<HTMLElement>(null);
    const [wide, setWide] = useState(false);

    useLayoutEffect(() => {
        const resize = () => setWide(shell.current!.clientWidth >= 648);
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(shell.current!);
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        function shortcut(event: KeyboardEvent) {
            if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || !search.current?.offsetWidth)
                return;
            if (event.target instanceof Element && event.target.closest('input, textarea, [role=dialog], dialog'))
                return;
            event.preventDefault();
            search.current.focus();
        }
        document.addEventListener('keydown', shortcut);
        return () => document.removeEventListener('keydown', shortcut);
    }, []);

    const term = normalize(query);
    const results = members.filter((m) => normalize([m.name, m.owner, m.email].join(' ')).includes(term));
    const selected =
        results.find((m) => (wide && chosenId !== null ? m.id === chosenId : String(m.id) === detail)) ??
        (wide ? results[0] : undefined);
    const active = selected ? results.indexOf(selected) : -1;
    useKeptPlace(list, 'members');
    const row = (i: number) => list.current?.querySelectorAll('button')[i];

    useLayoutEffect(() => {
        if (wide && active >= 0) row(active)?.scrollIntoView({ block: 'nearest' });
    }, [wide, active, query]);
    const lost = !wide && detail !== null && !selected;
    useEffect(() => {
        if (lost) drop();
    }, [lost, drop]);

    const reading = wide ? undefined : selected?.id;
    const readBefore = useRef(reading);
    const showReading = useEffectEvent((before: number | undefined) => {
        if (reading !== undefined) inspector.current?.querySelector('button')?.focus();
        else if (before !== undefined && !wide)
            (row(results.findIndex((m) => m.id === before)) ?? search.current ?? row(0))?.focus();
    });
    useLayoutEffect(() => {
        const before = readBefore.current;
        readBefore.current = reading;
        if (reading !== before) showReading(before);
    }, [reading]);

    function back() {
        if (wide) row(active)?.focus();
        else hide();
    }

    function jump(index: number) {
        if (!results[index]) return;
        row(index)?.focus();
        if (wide) select(results[index]);
    }

    return (
        <>
            {problem && !naming && (
                <Message problem className="mx-5 my-2">
                    {copy[problem]}
                </Message>
            )}
            <div ref={shell} className="flex min-h-0 flex-1 flex-col selection:bg-sky selection:text-deep">
                {(wide || !selected) && (
                    <header
                        className={cn(
                            'flex flex-wrap items-center gap-2 px-5 py-4 max-md:pt-2.5 max-md:pb-1.5',
                            wide && 'border-b border-rule px-[clamp(22px,2.5vw,38px)] py-5',
                        )}
                    >
                        <h1
                            className={cn(
                                'mr-auto flex items-baseline gap-2 max-md:text-[24px]',
                                !wide && admin && 'w-full',
                            )}
                        >
                            {title}
                            <span className="text-[18px] font-medium text-sub tabular-nums">{members.length}</span>
                        </h1>
                        <Button
                            variant="primary"
                            className="whitespace-nowrap"
                            disabled={busy}
                            onClick={() => {
                                report(null);
                                open({ kind: 'create' });
                            }}
                        >
                            <Icon name="add" />
                            {copy.createAgent}
                        </Button>
                        {admin && (
                            <>
                                <Button
                                    variant="link"
                                    className="whitespace-nowrap"
                                    onClick={() => open({ kind: 'invite' })}
                                >
                                    <Icon name="addPerson" />
                                    {copy.inviteMember}
                                </Button>
                                <IconButton
                                    icon="more"
                                    className="size-10"
                                    hint
                                    label={copy.memberTools}
                                    onClick={() => open({ kind: 'tools' })}
                                />
                            </>
                        )}
                    </header>
                )}
                <div className="flex min-h-0 flex-1">
                    <section
                        aria-label={title}
                        className={cn(
                            'flex min-h-0 min-w-0 flex-col',
                            wide
                                ? 'w-[clamp(285px,40%,454px)] shrink-0 border-r border-rule bg-tint pt-5'
                                : selected
                                  ? 'hidden'
                                  : 'flex-1',
                        )}
                    >
                        {(members.length > 1 || query) && (
                            <div className="relative mx-5 mb-2.5 flex items-center">
                                <Icon name="find" className="pointer-events-none absolute left-3 text-sub" />
                                <input
                                    ref={search}
                                    type="search"
                                    placeholder={searchLabel}
                                    aria-label={searchLabel}
                                    value={query}
                                    className={cn(
                                        'w-full min-w-0 rounded-button border border-rule px-10 py-2 text-[16px] caret-blue placeholder:text-sub max-md:focus:border-transparent max-md:focus:outline-blue md:focus:border-blue [&::-webkit-search-cancel-button]:hidden',
                                        wide ? 'bg-surface' : 'bg-tint',
                                    )}
                                    onChange={(event) => {
                                        choose(null);
                                        setQuery(event.target.value);
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Escape') setQuery('');
                                        if (event.key === 'ArrowDown') {
                                            event.preventDefault();
                                            jump(0);
                                        }
                                        if (event.key === 'Enter' && results[0]) {
                                            inspect(results[0]);
                                        }
                                    }}
                                />
                                {query ? (
                                    <IconButton
                                        icon="close"
                                        className="absolute right-1"
                                        label={copy.clearSearch}
                                        onClick={() => {
                                            setQuery('');
                                            search.current?.focus();
                                        }}
                                    />
                                ) : (
                                    wide && (
                                        <kbd
                                            className="pointer-events-none absolute right-3 rounded-small px-1 font-mono text-sm text-sub"
                                            aria-hidden
                                        >
                                            /
                                        </kbd>
                                    )
                                )}
                            </div>
                        )}
                        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
                            {!results.length && (
                                <p role="status" className="px-3 py-5">
                                    {copy.noMembersFound}
                                </p>
                            )}
                            {results.map((m, i: number) => {
                                const current = i === active;
                                const status = m.blocked ? copy.blockedAgent : m.paused ? copy.pausedAgent : null;
                                return (
                                    <button
                                        key={m.id}
                                        type="button"
                                        aria-current={current || undefined}
                                        className={cn(
                                            pressable,
                                            'group min-h-[64px] w-full justify-start gap-3 px-2.5 py-2 text-left focus-visible:-outline-offset-3',
                                            current
                                                ? 'bg-action text-white focus-visible:outline-white'
                                                : 'hover:bg-canvas',
                                        )}
                                        onClick={() => select(m)}
                                        onKeyDown={(event) => {
                                            switch (event.key) {
                                                case 'ArrowUp':
                                                    if (i) jump(i - 1);
                                                    else search.current?.focus();
                                                    break;
                                                case 'ArrowDown':
                                                    jump(i + 1);
                                                    break;
                                                case 'Home':
                                                    jump(0);
                                                    break;
                                                case 'End':
                                                    jump(results.length - 1);
                                                    break;
                                                case 'Escape':
                                                    search.current?.focus();
                                                    break;
                                                case 'ArrowRight':
                                                case 'Enter':
                                                    inspect(m);
                                                    break;
                                                default:
                                                    return;
                                            }
                                            event.preventDefault();
                                        }}
                                    >
                                        <MemberAvatar member={m} />
                                        <span className="min-w-0 flex-1">
                                            <span className="flex flex-wrap items-center gap-x-1.5">
                                                <span className="wrap-anywhere">{m.name}</span>
                                                {m.agent && <AgentBadge writer={{ kind: 'agent' }} />}
                                                {m.is_you && (
                                                    <span
                                                        className={cn(
                                                            'text-[14px] font-normal',
                                                            !current && 'text-sub',
                                                        )}
                                                    >
                                                        · {copy.you}
                                                    </span>
                                                )}
                                            </span>
                                            {(m.agent || m.email) && (
                                                <span
                                                    className={cn(
                                                        'block text-[14px] font-normal wrap-anywhere',
                                                        !current && 'text-sub',
                                                    )}
                                                >
                                                    {m.agent ? fill(copy.agentOwner, { name: m.owner }) : m.email}
                                                </span>
                                            )}
                                        </span>
                                        {m.is_admin && (
                                            <span
                                                className={cn(
                                                    'flex items-center gap-1 text-[13px] font-medium',
                                                    !current && 'text-sub',
                                                )}
                                            >
                                                <Icon name="shield" className="size-4" />
                                                {copy.role}
                                            </span>
                                        )}
                                        {status && (
                                            <span
                                                className={cn(
                                                    'text-[13px]',
                                                    !current && (m.blocked ? 'text-red' : 'text-sub'),
                                                )}
                                            >
                                                {status}
                                            </span>
                                        )}
                                        {(!wide || (current && !status && !m.is_admin)) && (
                                            <Icon name="next" className={cn('size-4', !current && 'text-sub')} />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                    {selected && (
                        <section
                            key={selected.id}
                            ref={inspector}
                            aria-label={selected.name}
                            tabIndex={-1}
                            onKeyDown={(event) => {
                                if (
                                    (event.key === 'Escape' &&
                                        !(event.target instanceof Element && event.target.closest('dialog'))) ||
                                    (event.key === 'ArrowLeft' && event.currentTarget === event.target)
                                )
                                    back();
                            }}
                            className="min-w-0 flex-1 overflow-y-auto outline-none"
                        >
                            <div
                                className={cn(
                                    'mx-auto max-w-[636px] pb-8',
                                    wide ? 'p-[clamp(22px,3vw,50px)]' : 'px-5 pt-2',
                                )}
                            >
                                {!wide && (
                                    <Button variant="link" className="mb-3 -ml-3.5" onClick={back}>
                                        <Icon name="back" />
                                        {title}
                                    </Button>
                                )}
                                <Profile
                                    member={selected}
                                    members={members}
                                    listing={listing}
                                    community={community}
                                    viewer={viewer}
                                    select={inspect}
                                    mutate={mutate}
                                    open={(next) => {
                                        report(null);
                                        open(next);
                                    }}
                                />
                            </div>
                        </section>
                    )}
                </div>
            </div>
            {action && (
                <MemberDialog
                    action={action}
                    listing={listing}
                    community={community}
                    open={open}
                    mutate={mutate}
                    busy={busy}
                    problem={problem}
                    report={report}
                />
            )}
        </>
    );
}
