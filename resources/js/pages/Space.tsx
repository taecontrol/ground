import { Head, router, usePage } from '@inertiajs/react';
import {
    createContext,
    createElement,
    type ReactNode,
    useContext,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import { CardFilters, CardList, type Filters } from '@/components/spaces/CardList';
import { useCardDraft } from '@/components/spaces/cardDrafts';
import { Board } from '@/components/spaces/Board';
import { SpaceTabs } from '@/components/spaces/SpaceTabs';
import { ReferenceErrors, Refusals } from '@/components/notes/CardReference';
import { isCard } from '@/components/notes/cards';
import { NoteList } from '@/components/notes/NoteList';
import { OpeningNote } from '@/components/notes/OpeningNote';
import { loadedReader, loadNoteReader, type Reader } from '@/components/notes/reader';
import { MovedNotice, PurgeDialog, TrashList, type Purging } from '@/components/notes/Trash';
import { saved, saveNow, uuid } from '@/components/notes/saving';
import { HistoryList } from '@/components/spaces/HistoryList';
import { AddMembers } from '@/components/spaces/AddMembers';
import { PeoplePanel } from '@/components/spaces/PeoplePanel';
import { OpeningSpace } from '@/components/spaces/OpeningSpace';
import { SettingsDialog, type Review } from '@/components/spaces/SettingsDialog';
import { SpaceHeader } from '@/components/spaces/SpaceHeader';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect, DialogSubject, dialogSubjectName } from '@/components/ui/Dialog';
import { PaneEmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Loading } from '@/components/ui/Loading';
import { Message } from '@/components/ui/Message';
import { Panel } from '@/components/ui/Panel';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { change, changeAndLand, problemOf, reread, send, takeWord, type Problem } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDetail } from '@/lib/detail';
import { useRunsAsApp } from '@/lib/install';
import { closePanels, goBack, showSpace, stepBack, unasked } from '@/lib/overlay';
import { keyHint, useAppShortcut } from '@/lib/shortcuts';
import { usePhoneWidth } from '@/lib/viewport';
import type {
    NoteRow,
    OpeningNote as Opening,
    SavedNote,
    SharedProps,
    ShownNote,
    ShownSpace,
    SpacePanel,
    SpacePerson,
    SpaceTab,
} from '@/types';

interface Props extends SharedProps {
    space: ShownSpace;
    panel: SpacePanel | null;
    notes: NoteRow[];
    note: ShownNote | null;
    creating?: string;
    opening?: Opening;
}

const POLL_MS = 5000;

function useNoteReader(opened: string | null, onMissing: () => void): Reader | null {
    const [reader, setReader] = useState(() => loadedReader);
    const missing = useEffectEvent(onMissing);

    useEffect(() => {
        if (loadedReader) {
            return;
        }
        let current = true;
        loadNoteReader().then(
            (module) => {
                if (current) {
                    setReader(module);
                }
            },
            () => {
                if (current && opened !== null) {
                    missing();
                }
            },
        );
        return () => {
            current = false;
        };
    }, [opened]);

    return reader ?? loadedReader;
}

let shown: { space: string; panel: SpacePanel | null } | null = null;

function opener(panel: SpacePanel): HTMLElement | null {
    const people = panel === 'people' || panel === 'adding';

    return (
        (panel === 'adding' ? document.querySelector<HTMLElement>('[data-opens=adding]') : null) ??
        document.querySelector<HTMLElement>(people ? '[data-opens=people]' : '[data-opens=menu]')
    );
}

function focusSoon(selector: string) {
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }));
}

type View = { tab: 'board'; expanded: number[] } | { tab: 'list'; filters: Filters } | null;

function viewOf(tab?: SpaceTab): View {
    if (tab === 'board') return { tab, expanded: [] };
    if (tab === 'list') return { tab, filters: {} };
    return null;
}

const SpaceView = createContext<{
    view: View;
    setView: (view: View) => void;
} | null>(null);

Space.layout = function SpaceLayout({ children }: { children: ReactNode }) {
    const { person, space } = usePage<Partial<Props>>().props;
    return (
        <Visit key={person?.id + ':' + space?.id} initial={space?.initial_view}>
            {children}
        </Visit>
    );
};

function Visit({ initial, children }: { initial?: SpaceTab; children: ReactNode }) {
    const [view, setView] = useState(() => viewOf(initial));
    return (
        <SpaceView value={{ view, setView }}>
            <ReferenceErrors>{children}</ReferenceErrors>
        </SpaceView>
    );
}

export default function Space() {
    const { space, is_admin } = usePage<Partial<Props>>().props;

    return space ? (
        <OpenedSpace />
    ) : (
        <Inside admin={is_admin === true} fills>
            <OpeningSpace />
        </Inside>
    );
}

function OpenedSpace() {
    const { space, panel, community, person, notes, note, creating, opening } = usePage<Props>().props;
    const { copy } = useLocale();
    const [problem, setProblem] = useState<Problem | null>(() => {
        const word = takeWord();
        return word && 'problem' in word ? word.problem : null;
    });
    const alertBox = useRef<HTMLDivElement>(null);
    const [left, setLeft] = useState(false);
    const [moved, setMoved] = useState<number | null>(null);
    const [purging, setPurging] = useState<Purging | null>(null);
    const phone = usePhoneWidth();
    const base = `/spaces/${space.id}`;
    const number = note?.number ?? opening?.number;
    const opened = creating ?? (number === undefined ? null : `note-${number}`);
    const reader = useNoteReader(opened, () => {
        showSpace(base, null);
        setProblem('unanswered');
    });
    const { view: current, setView } = useContext(SpaceView)!;
    const [draft, setDraft] = useCardDraft(person?.id, space.id);
    const tab = current?.tab ?? 'notes';
    const filters = current?.tab === 'list' ? current.filters : {};
    const activeFilters =
        filters.state && !space.states.some((s) => String(s.id) === filters.state)
            ? { ...filters, state: undefined }
            : filters;
    function selectView(next: SpaceTab) {
        if (next !== tab) setView(viewOf(next));
    }

    const [polling, setPolling] = useState(true);
    useEffect(() => {
        if (!polling) return;
        return router.poll(POLL_MS, { only: ['space', 'notes', 'note'] }, { background: 'pause' }).destroy;
    }, [polling]);
    const { detail: history, show: showHistory, hide: hideHistory } = useDetail('history', note !== null);
    const [restored, setRestored] = useState<SavedNote | null>(null);
    useEffect(() => {
        setRestored(null);
    }, [note?.number]);
    const name = community ?? '';
    const open = space.visibility === 'open';
    const alone = space.on_list && space.people.length === 1;
    const last = alone && !open;
    const leaving = panel === 'leaving' && space.on_list && !open && !last;
    const docked =
        panel === 'adding' && !space.on_list
            ? 'people'
            : panel === 'people' || panel === 'adding' || panel === 'history' || (panel === 'trash' && space.trash)
              ? panel
              : null;
    const settings =
        (panel === 'settings' || panel === 'opening' || panel === 'closing' || panel === 'deleting') &&
        (space.on_list || space.can_keep);
    const review: Review | null =
        panel === 'opening' && !open && space.on_list
            ? 'open'
            : panel === 'closing' && open && space.can_keep
              ? 'close'
              : panel === 'deleting' && space.can_keep
                ? 'delete'
                : null;
    const failures = useContext(Refusals)?.failures;
    const rejected =
        failures &&
        space.on_list &&
        notes.find((row) => row.number !== note?.number && isCard(row) && failures[row.number]);
    const alert = problem && (
        <Message problem className="mb-3">
            {copy[problem]}
        </Message>
    );

    useLayoutEffect(() => {
        if (!panel && shown?.space === space.id && shown.panel) {
            opener(shown.panel)?.focus({ preventScroll: true });
        }
        shown = { space: space.id, panel };
    }, [panel, space.id]);

    useEffect(() => {
        if (problem) {
            alertBox.current?.scrollIntoView({ block: 'nearest' });
        }
    }, [problem]);

    async function act(method: 'post' | 'put' | 'delete', url: string, data?: unknown): Promise<boolean> {
        const reply = await change(method, url, data);
        setProblem(reply.problem);

        return reply.ok && !reply.problem;
    }

    async function join() {
        if (await act('post', `${base}/membership`)) {
            setLeft(false);
            focusSoon(current ? '#' + tab : '[data-slot=empty-title]');
        }
    }

    async function leave() {
        if (!open) {
            show('leaving');
            return;
        }
        await saveNow(space.id);
        if (await act('delete', `${base}/membership`)) {
            setLeft(true);
            focusSoon('[data-empty-action]');
        }
    }

    async function leaveForGood() {
        await saveNow(space.id);
        setProblem(await changeAndLand('delete', `${base}/membership`, '/spaces', 'land'));
    }

    async function guideBy(number: number, on: boolean) {
        await (on ? act('put', `${base}/guide`, { note: number }) : act('delete', `${base}/guide/${number}`));
    }

    async function trashNote(number: number) {
        await saveNow(space.id, number);
        if (!saved(number)) {
            setProblem('actionFailed');
            return;
        }
        const reply = await send('delete', `/notes/${number}`);
        router.clearHistory();
        if (!reply.ok) {
            setProblem(problemOf(reply, await reread()));
            return;
        }
        setProblem(null);
        setMoved(number);
        if (window.location.pathname === `/notes/${number}`) {
            showSpace(base, null, undefined, (props) => ({
                notes: (props.notes as NoteRow[]).filter((row) => row.number !== number),
            }));
        }
    }

    async function undo(number: number) {
        if (await act('put', `${base}/trash/${number}`)) {
            setMoved(null);
            router.visit(`/notes/${number}`, { preserveState: true, preserveScroll: true });
        }
    }

    async function restore(number: number) {
        if ((await act('put', `${base}/trash/${number}`)) && moved === number) {
            setMoved(null);
        }
    }

    async function purge(entry: Purging) {
        setProblem(await changeAndLand('delete', `${base}/trash/${entry.number}`, `${base}/trash`, 'land'));
    }

    function keepPurging(entry: Purging) {
        setPurging(null);
        window.requestAnimationFrame(() =>
            document.querySelector<HTMLElement>(`[data-purge="${entry.number}"]`)?.focus(),
        );
    }

    const reading = opened !== null;
    const cards = current && !reading ? notes.filter(isCard) : [];
    const member = space.on_list;

    function newNote() {
        setMoved(null);
        router.cancelAll({ sync: false });
        router.push({
            url: `${base}?new`,
            preserveState: true,
            preserveScroll: true,
            props: (props) => ({ ...props, note: null, ...unasked, creating: uuid() }),
        });
    }

    useAppShortcut(({ key }) => (member && key.toLowerCase() === 'n' ? newNote : undefined));

    function openNote(chosen: number) {
        if (chosen !== number) {
            setMoved(null);
            router.visit(`/notes/${chosen}`, { preserveState: true, preserveScroll: true });
        }
    }

    function closeNote() {
        if (note?.trashed && space.trash_count !== null) {
            showSpace(base, 'trash', () => focusSoon(`[data-purge="${number}"]`));
            return;
        }
        showSpace(base, null, () => {
            if (current) {
                window.requestAnimationFrame(() =>
                    (
                        document.querySelector<HTMLElement>(
                            tab === 'board' ? `[data-card="${number}"] button` : `[data-row="${number}"]`,
                        ) ?? document.getElementById(tab)
                    )?.focus(),
                );
            } else focusSoon(number ? `[data-row="${number}"]` : '[data-new]');
        });
    }

    const installed = useRunsAsApp();
    const newNoteKeys = keyHint('N');
    const newNoteButton = (variant: 'link' | 'primary') => (
        <Button
            variant={variant}
            data-new=""
            className="shrink-0"
            aria-keyshortcuts={installed ? newNoteKeys.spoken : undefined}
            onClick={newNote}
        >
            <Icon name="add" />
            {copy.newNote}
            {installed && (
                <kbd aria-hidden="true" className="font-mono text-[12px] font-medium max-md:hidden">
                    {newNoteKeys.shown}
                </kbd>
            )}
        </Button>
    );

    const notice = !member && (
        <p className="px-7 pb-3 text-[15px] max-md:px-4 @max-[780px]:px-5">{left ? copy.leftSpace : copy.visitor}</p>
    );

    const action = member ? (
        newNoteButton('link')
    ) : (
        <Button variant="primary" data-empty-action="" className="shrink-0" onClick={join}>
            <Icon name="add" />
            {copy.joinSpace}
        </Button>
    );

    const adds = (person: SpacePerson) => act('post', `${base}/people`, { person: person.id });
    const removes = (person: SpacePerson) => act('delete', `${base}/people/${person.id}`);
    const close = () => closePanels(base);
    const revoke = (id: number) => act('delete', `${base}/agents/${id}`);
    const show = (next: SpacePanel) => showSpace(base, next);

    if (reader && note && history !== null) {
        return (
            <Inside admin={space.is_admin} fills>
                <Head title={copy.versionHistory} />
                <reader.NoteHistory
                    note={note}
                    cards={history === 'cards'}
                    onClose={(saved) => {
                        setRestored(saved ?? null);
                        hideHistory();
                    }}
                />
            </Inside>
        );
    }

    return (
        <Inside admin={space.is_admin} fills>
            <Head title={`${space.name} · Ground`} />
            <div className={cn('flex-none', reading && 'max-[1090px]:hidden')}>
                <SpaceHeader
                    space={space}
                    panel={panel}
                    last={last}
                    onPeople={() => (docked === 'people' || docked === 'adding' ? close() : show('people'))}
                    onSettings={() => show('settings')}
                    onHistory={() => show('history')}
                    onTrash={() => show('trash')}
                    onJoin={join}
                    onLeave={leave}
                />
            </div>
            {rejected && (
                <Message problem className="mx-7 mt-4 flex-none max-md:mx-4">
                    <Button variant="link" onClick={() => openNote(rejected.number)}>
                        {fill(copy.noteNumber, { n: String(rejected.number) })}
                    </Button>
                    {failures[rejected.number].error}
                </Message>
            )}
            {!docked && !leaving && !purging && alert && (
                <div ref={alertBox} className="mx-7 mt-4 flex-none max-md:mx-4">
                    {alert}
                </div>
            )}
            {moved !== null && member && !reading && !notes.some((row) => row.number === moved) && (
                <div className="mx-7 mt-4 flex-none max-md:mx-4">
                    <MovedNotice number={moved} onUndo={() => undo(moved)} />
                </div>
            )}
            <div className="flex min-h-80 flex-1">
                <div className={cn('flex min-h-0 min-w-0 flex-col', reading ? 'contents' : '@container flex-1')}>
                    {!reading && (
                        <div className="flex flex-none flex-wrap items-center gap-x-4 px-7 py-3 max-md:px-3 max-md:pt-0 max-md:pb-1 @max-[900px]:gap-x-2 md:@max-[900px]:py-2 @max-[22rem]:gap-x-1 @max-[22rem]:px-2">
                            <SpaceTabs space={space} selected={tab} onSelect={selectView} />
                            {current?.tab === 'list' && (
                                <CardFilters
                                    cards={cards}
                                    states={space.states}
                                    filters={activeFilters}
                                    setFilters={(filters) => setView({ ...current, filters })}
                                />
                            )}
                            {(notes.length > 0 || current) && (
                                <div className="ml-auto @max-[25rem]:[&_button]:px-1 @max-[22rem]:[&_button]:text-[13px] @max-[25rem]:[&_svg]:hidden">
                                    {action}
                                </div>
                            )}
                        </div>
                    )}
                    <div
                        className={reading ? 'contents' : 'flex min-h-0 flex-1 flex-col'}
                        id="space-view"
                        role={reading ? undefined : 'tabpanel'}
                        aria-labelledby={reading ? undefined : tab}
                    >
                        {current?.tab === 'list' && !reading ? (
                            <>
                                {notice}
                                <CardList
                                    space={space.id}
                                    cards={cards}
                                    states={space.states}
                                    filters={activeFilters}
                                    openNote={openNote}
                                />
                            </>
                        ) : current?.tab === 'board' && !reading ? (
                            <>
                                {notice}
                                <Board
                                    draft={draft}
                                    setDraft={setDraft}
                                    expanded={current.expanded}
                                    setExpanded={(expanded) => setView({ ...current, expanded })}
                                    key={space.id + String(member)}
                                    space={space}
                                    cards={cards}
                                    openNote={openNote}
                                    poll={{ polling, start: () => setPolling(true), stop: () => setPolling(false) }}
                                />
                            </>
                        ) : notes.length > 0 || reading ? (
                            <NoteList
                                space={space.id}
                                rows={notes}
                                active={number ?? null}
                                split={reading}
                                action={action}
                                notice={notice}
                            />
                        ) : (
                            <PaneEmptyState
                                title={alone && !space.agents.length ? copy.onlyOneHere : copy.noNotes}
                                sheets={Math.max(1, space.people.length + space.agents.length)}
                            >
                                {!member && (
                                    <>
                                        <p className={emptyStateText}>{left ? copy.leftSpace : copy.visitor}</p>
                                        <Button
                                            variant="primary"
                                            className="mt-5"
                                            data-empty-action=""
                                            pendingAnnouncement={left ? copy.joinAgain : copy.joinSpace}
                                            onClick={join}
                                        >
                                            <Icon name="add" />
                                            {left ? copy.joinAgain : copy.joinSpace}
                                        </Button>
                                    </>
                                )}
                                {member && (
                                    <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                                        {newNoteButton('primary')}
                                        {alone && (
                                            <Button data-opens="adding" onClick={() => show('adding')}>
                                                <Icon name="addPerson" />
                                                {copy.addMembers}
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </PaneEmptyState>
                        )}
                    </div>
                </div>
                {reading &&
                    (opening && !note ? (
                        <OpeningNote
                            {...opening}
                            backLabel={phone ? copy.back : copy[tab]}
                            onBack={phone ? () => goBack(closeNote) : closeNote}
                            onClose={closeNote}
                        />
                    ) : reader ? (
                        createElement(reader.NoteReader, {
                            key: `${opened}-${note?.trashed ? 'trashed' : 'live'}`,
                            space: space.id,
                            note,
                            tagChoices: notes.flatMap((row) => row.tags),
                            writable: note ? note.can_write : member,
                            guide: notes.some((row) => row.guide && row.number === note?.number),
                            onGuide: member ? guideBy : undefined,
                            onTrash: member ? trashNote : undefined,
                            onRestore: restore,
                            onPurge: setPurging,
                            onOpenNote: openNote,
                            backLabel: phone ? copy.back : copy[tab],
                            onBack: phone ? () => goBack(closeNote) : undefined,
                            onClose: closeNote,
                            onHistory: (cards = false) => showHistory(cards ? 'cards' : 'text'),
                            onProblem: setProblem,
                            restored: restored?.number === note?.number ? (restored ?? undefined) : undefined,
                            joinPrompt: !member && (
                                <div className="mb-4 flex items-center justify-between gap-2 min-[1090px]:hidden">
                                    <p className="text-[15px]">{copy.joinToEdit}</p>
                                    <Button variant="primary" className="shrink-0" onClick={join}>
                                        {copy.joinSpace}
                                    </Button>
                                </div>
                            ),
                        })
                    ) : (
                        <Loading shape="text" className="p-7 max-md:p-5" />
                    ))}
                {docked && !(phone && purging) && (
                    <Panel
                        title={
                            docked === 'trash'
                                ? copy.trash
                                : docked === 'history'
                                  ? copy.spaceHistory
                                  : docked === 'adding'
                                    ? copy.addMembers
                                    : copy.spacePeople
                        }
                        context={space.name}
                        onBack={docked === 'adding' ? () => stepBack(`${base}/people`) : undefined}
                        onClose={close}
                    >
                        {!purging && alert && <div ref={alertBox}>{alert}</div>}
                        {docked === 'trash' ? (
                            <TrashList entries={space.trash ?? []} onRestore={restore} onPurge={setPurging} />
                        ) : docked === 'history' ? (
                            space.history ? (
                                <HistoryList states={space.states} lines={space.history} community={name} />
                            ) : (
                                <Loading shape="list" />
                            )
                        ) : docked === 'adding' ? (
                            <AddMembers
                                key={space.id}
                                space={space}
                                onChange={(candidate, access) => {
                                    if (candidate.kind === 'person')
                                        return access ? adds(candidate) : removes(candidate);
                                    return access
                                        ? act('put', `${base}/agents/${candidate.id}`, { access })
                                        : revoke(candidate.id);
                                }}
                            />
                        ) : (
                            <PeoplePanel
                                key={space.id}
                                space={space}
                                last={last}
                                onAdding={() => show('adding')}
                                onAdd={adds}
                                onRemove={removes}
                                onRevoke={revoke}
                                onJoin={join}
                                onLeave={leave}
                            />
                        )}
                    </Panel>
                )}
            </div>
            {purging && member && (
                <PurgeDialog
                    entry={purging}
                    alert={alert}
                    onPurge={() => purge(purging)}
                    onCancel={() => keepPurging(purging)}
                />
            )}
            {settings && <SettingsDialog space={space} review={review} community={name} onClose={close} />}
            {leaving && (
                <Dialog
                    title={copy.leaveSpaceTitle}
                    icon="exit"
                    clearsClose
                    described
                    onClose={() => stepBack(base, `${base}/people`)}
                >
                    <DialogSubject>
                        <strong className={dialogSubjectName}>{space.name}</strong>
                    </DialogSubject>
                    <DialogEffect>{copy.leaveSpaceEffect}</DialogEffect>
                    {alert}
                    <Choices
                        label={copy.leaveSpace}
                        onConfirm={leaveForGood}
                        onCancel={() => stepBack(base, `${base}/people`)}
                    />
                </Dialog>
            )}
        </Inside>
    );
}
