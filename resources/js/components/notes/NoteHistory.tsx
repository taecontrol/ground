import { RequestHistory } from '@/components/inbox/RequestHistory';
import type { RequestLog } from '@/components/inbox/useReply';
import { router } from '@inertiajs/react';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Loading } from '@/components/ui/Loading';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock, day } from '@/lib/dates';
import type { CardRevision, CardState, NoteCitation, SavedNote, ShownNote } from '@/types';
import { AgentBadge, clientName } from './Attribution';
import { CardHistory } from './CardHistory';
import { Comparison } from './Comparison';
import { release, restore, same, useSession, uuid, type Basis } from './saving';

type Edition = Pick<Basis, 'text_version' | 'by' | 'at'>;
export type Snapshot = Basis & { citations: NoteCitation[] };

interface History extends RequestLog {
    states: CardState[];
    cards: CardRevision[];
    current: Snapshot;
    earlier: Edition[];
}

interface Props {
    cards: boolean;
    note: ShownNote;
    onClose: (saved?: SavedNote) => void;
}

function useVersion(url: string | null) {
    const [result, setResult] = useState<{ url: string; text: Snapshot | null } | null>(null);
    const version = result?.url === url ? result.text : undefined;
    const hasCitations = useEffectEvent(() => Boolean(version?.citations.length));
    useEffect(() => {
        if (!url) {
            setResult(null);
            return;
        }
        let controller: AbortController;
        function read(path: string) {
            controller?.abort();
            controller = new AbortController();
            const { signal } = controller;
            void send<Snapshot>('get', path, undefined, {}, signal).then((reply) => {
                if (signal.aborted) return;
                const text = reply.ok ? reply.body : null;
                setResult((last) => {
                    if (
                        last?.url === path &&
                        last.text &&
                        text &&
                        JSON.stringify(last.text.citations) === JSON.stringify(text.citations)
                    )
                        return last;
                    return { url: path, text };
                });
            });
        }
        read(url);
        const off = router.on('success', () => {
            if (hasCitations()) read(url);
        });
        return () => {
            off();
            controller.abort();
        };
    }, [url]);
    return version;
}

function Unavailable({ retry }: { retry: () => void }) {
    const { copy } = useLocale();
    return (
        <div className="flex flex-wrap items-center gap-3 p-5">
            <Message problem>{copy.historyUnavailable}</Message>
            <Button onClick={retry}>{copy.retryHistory}</Button>
        </div>
    );
}

export function NoteHistory({ note, onClose, cards }: Props) {
    const [showCards, setShowCards] = useState(cards);
    const { copy, locale } = useLocale();
    const base = `/notes/${note.number}/versions`;
    const [history, setHistory] = useState<History | null>();
    const [chosen, setChosen] = useState(0);
    const [against, setAgainst] = useState(0);
    const [opening] = useState(uuid);
    const session = useSession(opening);
    const [unconfirmed, setUnconfirmed] = useState(false);
    const heading = useRef<HTMLHeadingElement>(null);
    const reader = useRef<HTMLDivElement>(null);
    const current = history?.current;
    const earlier = history?.earlier ?? [];
    const selected = useVersion(chosen ? `${base}/${chosen}` : null);
    const reference = useVersion(against ? `${base}/${against}` : null);
    const target = chosen ? selected : current;
    const other = against ? reference : current;
    const saving = session !== undefined;
    const failed = session?.saving === 'refused' || session?.saving === 'too_long';
    const busy = saving && !failed && !unconfirmed;

    useLayoutEffect(() => {
        heading.current?.focus();
        return () => release(opening);
    }, [opening]);
    useLayoutEffect(() => {
        reader.current?.scrollTo(0, 0);
    }, [chosen, against]);

    useEffect(() => {
        if (history !== undefined) return;
        const controller = new AbortController();
        void send<History>('get', base, undefined, {}, controller.signal).then((reply) => {
            if (controller.signal.aborted) return;
            const data = reply.ok ? reply.body : null;
            setChosen(showCards && data?.cards.length ? 0 : (data?.earlier[0]?.text_version ?? 0));
            setAgainst(0);
            setHistory(data);
        });
        return () => controller.abort();
    }, [base, history, showCards]);

    const finish = useEffectEvent((saved: SavedNote) => {
        release(opening);
        onClose(saved);
    });
    const saved = session?.last;
    useEffect(() => {
        if (!saved && !failed) return;
        let here = true;
        void refresh<{ note: ShownNote }>(['note', 'notes', 'space']).then((fresh) => {
            if (!here || !saved) return;
            if (fresh?.note?.number === note.number && fresh.note.text_version >= saved.text_version) finish(saved);
            else setUnconfirmed(true);
        });
        return () => {
            here = false;
        };
    }, [saved, failed, note.number]);

    const { editions, stamp } = useMemo(() => {
        const editions = history ? [history.current, ...history.earlier] : [];
        const labels = editions.map((item) => day(item.at, locale) + ', ' + clock(item.at));
        const stamps = new Map<number, string>();
        for (const [i, label] of labels.entries()) {
            const duplicate = labels[i - 1] === label || labels[i + 1] === label;
            stamps.set(editions[i].text_version, duplicate ? label + ' · ' + (editions.length - i) : label);
        }
        return { editions, stamp: (item: Edition) => stamps.get(item.text_version) ?? '' };
    }, [history, locale]);
    function close() {
        release(opening);
        if (unconfirmed || failed) window.location.reload();
        else onClose();
    }
    const chosenEdition = earlier.find((item) => item.text_version === chosen);
    const comparison = earlier.find((item) => item.text_version === against) ?? current;

    function choose(id: number) {
        if (against === id) setAgainst(chosen);
        setChosen(id);
    }
    function picker(label: string, item: Edition, primary: boolean) {
        return (
            <label
                className={cn(
                    'relative block min-w-0 flex-1 text-[14px] font-medium text-sub min-[998px]:mx-3 min-[998px]:mt-5 min-[998px]:flex-none min-[998px]:border-t min-[998px]:border-rule min-[998px]:pt-4',
                    primary && 'min-[998px]:hidden',
                )}
            >
                {label}
                <span className="mt-1.5 flex min-h-11 items-center justify-between gap-1 rounded-button border border-edge px-3 py-2 text-ink hover:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-focus max-xs:px-2 md:has-focus-visible:outline-3">
                    <span>
                        {item === current && <span className="max-[998px]:hidden">{copy.currentVersion} · </span>}
                        {stamp(item)}
                    </span>
                    <Icon name="expand" className="size-4 flex-none" />
                    <select
                        aria-label={label}
                        disabled={busy}
                        className="absolute inset-0 size-full cursor-pointer opacity-0"
                        value={item.text_version}
                        onChange={(e) =>
                            primary
                                ? choose(Number(e.target.value))
                                : setAgainst(
                                      Number(e.target.value) === current?.text_version ? 0 : Number(e.target.value),
                                  )
                        }
                    >
                        {(primary ? earlier : editions).map((v) => (
                            <option
                                key={v.text_version}
                                value={v.text_version}
                                disabled={!primary && v.text_version === chosen}
                            >
                                {v === current ? copy.currentVersion + ' · ' : ''}
                                {stamp(v)} · {v.by.name}
                            </option>
                        ))}
                    </select>
                </span>
                <span className="mt-1.5 block text-[13px] leading-snug font-normal wrap-anywhere min-[998px]:hidden">
                    {item.by.name} <AgentBadge writer={item.by} />
                    <br />
                    {clientName(item.by, copy)}
                </span>
            </label>
        );
    }

    const timeline = showCards && history && history.cards.length > 0;
    const unavailable = history === null || target === null || other === null;
    const ready = (!timeline || chosen !== 0) && !unavailable && current && target && other;
    const restoreLabel = chosenEdition && fill(copy.restoreVersion, { when: stamp(chosenEdition) });
    return (
        <section
            className="flex min-h-0 flex-1 flex-col overflow-auto tabular-nums min-[998px]:grid min-[998px]:grid-cols-[clamp(305px,31%,370px)_minmax(0,1fr)] min-[998px]:grid-rows-[auto_minmax(0,1fr)]"
            onKeyDown={(e) => {
                if (e.key === 'Escape' && !busy && !e.defaultPrevented) close();
            }}
        >
            <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-rule pl-2.5 min-[998px]:min-h-[68px]">
                <IconButton icon="back" label={copy.backToNote} className="size-11" disabled={busy} onClick={close} />
                <h1
                    ref={heading}
                    tabIndex={-1}
                    className="text-[16px] font-bold tracking-[-0.015em] outline-none min-[998px]:text-[18px]"
                >
                    {timeline
                        ? `${copy.cardHistory} #${note.number}`
                        : fill(copy.historyOfNote, { n: String(note.number) })}
                </h1>
                {!!history?.requests?.length && <RequestHistory number={note.number} />}
                {history && history.cards.length > 0 && (
                    <Button
                        variant="link"
                        className="ml-auto"
                        disabled={busy}
                        onClick={() => {
                            if (timeline && !chosen && earlier.length) setChosen(earlier[0].text_version);
                            setShowCards(!showCards);
                        }}
                    >
                        {timeline ? copy.versions : copy.cardHistory}
                    </Button>
                )}
            </header>
            {timeline ? (
                <div className="min-h-0 overflow-auto min-[998px]:col-span-2 min-[998px]:row-start-2">
                    <CardHistory states={history.states} changes={history.cards} />
                </div>
            ) : (
                history &&
                !unavailable && (
                    <aside className="flex max-h-[35dvh] shrink-0 items-start gap-3 overflow-auto border-b border-rule px-5 py-4 max-xs:px-4 min-[998px]:col-start-1 min-[998px]:row-start-2 min-[998px]:max-h-none min-[998px]:flex-col min-[998px]:items-stretch min-[998px]:gap-0 min-[998px]:overflow-auto min-[998px]:border-r min-[998px]:border-b-0 min-[998px]:px-2 min-[998px]:py-5">
                        <div
                            className={cn(
                                'min-[998px]:min-h-0 min-[998px]:overflow-y-auto',
                                earlier.length > 0 && 'max-[998px]:hidden',
                            )}
                        >
                            <h2 className="mx-3 mb-3 text-[22px] font-bold tracking-[-0.02em] max-[998px]:hidden">
                                {copy.versions}{' '}
                                <span className="text-[14px] font-medium text-sub">{editions.length}</span>
                            </h2>
                            <ol>
                                {editions.map((item) => {
                                    const active = item.text_version === chosen;
                                    const row = (
                                        <>
                                            <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                                                {stamp(item)}{' '}
                                                {item === current && (
                                                    <span className="ml-auto text-[13px] font-medium text-sub">
                                                        {copy.currentVersion}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="mt-1 block text-[13px] font-normal wrap-anywhere text-sub">
                                                {item.by.name} <AgentBadge writer={item.by} /> ·{' '}
                                                {clientName(item.by, copy)}
                                            </span>
                                        </>
                                    );
                                    const style = cn(
                                        'relative block w-full rounded-button text-left leading-[1.5] wrap-anywhere min-[998px]:p-[12px] min-[998px]:pl-[38px] min-[998px]:before:absolute min-[998px]:before:top-[19px] min-[998px]:before:left-[14px] min-[998px]:before:size-[10px] min-[998px]:before:rounded-full min-[998px]:before:border min-[998px]:before:border-sub',
                                        active && 'bg-sky text-blue before:border-blue before:bg-blue',
                                    );
                                    return (
                                        <li
                                            key={item.text_version}
                                            className="relative not-last:after:absolute not-last:after:top-[33px] not-last:after:left-[18px] not-last:after:h-[calc(100%-18px)] not-last:after:w-px not-last:after:bg-edge"
                                        >
                                            {item === current ? (
                                                <div className={style}>{row}</div>
                                            ) : (
                                                <Button
                                                    variant="ghost"
                                                    disabled={busy}
                                                    aria-pressed={active}
                                                    className={cn(style, !active && 'text-ink')}
                                                    onClick={() => choose(item.text_version)}
                                                >
                                                    {row}
                                                </Button>
                                            )}
                                        </li>
                                    );
                                })}
                            </ol>
                        </div>
                        {chosenEdition && comparison && (
                            <>
                                {picker(copy.version, chosenEdition, true)}
                                {picker(copy.compareWith, comparison, false)}
                            </>
                        )}
                    </aside>
                )
            )}
            <div
                hidden={!!timeline}
                ref={reader}
                role="region"
                aria-label={copy.versionHistory}
                tabIndex={0}
                aria-busy={!unavailable && !ready}
                className="@container min-h-0 flex-1 overflow-auto focus-visible:-outline-offset-4 min-[998px]:col-start-2 min-[998px]:row-start-2 max-[998px]:[@media(max-height:520px)]:flex-none max-[998px]:[@media(max-height:520px)]:overflow-visible"
            >
                {unavailable ? (
                    <Unavailable
                        retry={() => {
                            setChosen(0);
                            setAgainst(0);
                            setHistory(undefined);
                        }}
                    />
                ) : ready ? (
                    <Comparison
                        key={chosen + ':' + against}
                        selected={target}
                        other={other}
                        current={current}
                        live={note}
                        label={stamp}
                    />
                ) : (
                    <Loading shape="text" className="h-full p-7 max-md:p-5" />
                )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-rule px-5 py-3 max-[998px]:empty:hidden min-[998px]:col-start-2 min-[998px]:row-start-1 min-[998px]:border-t-0 min-[998px]:border-b max-[998px]:[@media(max-height:520px)]:sticky max-[998px]:[@media(max-height:520px)]:bottom-0 max-[998px]:[@media(max-height:520px)]:bg-surface">
                {(failed || unconfirmed || session?.saving === 'retrying') && (
                    <span role="alert" className="text-[14px] text-red">
                        {session?.saving === 'retrying' ? copy.restoreRetrying : copy.restoreFailed}
                    </span>
                )}
                {!timeline &&
                    ready &&
                    note.can_write &&
                    restoreLabel &&
                    !failed &&
                    !unconfirmed &&
                    (same(current, target) ? (
                        <span className="text-[14px] text-sub">{copy.sameVersion}</span>
                    ) : (
                        <Button
                            variant="primary"
                            className="max-[998px]:w-full"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => restore(opening, note, current, target)}
                        >
                            {restoreLabel}
                        </Button>
                    ))}
            </div>
        </section>
    );
}
