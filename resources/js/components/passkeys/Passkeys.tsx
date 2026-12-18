import { usePoll } from '@inertiajs/react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Choices, Dialog, DialogEffect, DialogSubject, dialogDetail, dialogSubjectName } from '@/components/ui/Dialog';
import { Dotted } from '@/components/ui/Dotted';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Callout, Message } from '@/components/ui/Message';
import { Section } from '@/components/ui/Page';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { clock, day } from '@/lib/dates';
import { passkeyNameInput } from '@/lib/passkeys';
import { useKeepFocusedFieldVisible } from '@/lib/viewport';
import type { Keyring, ListedPasskey, NewPairingLink } from '@/types';
import { AddPasskey } from './AddPasskey';
import { RenamePasskey } from './RenamePasskey';

const WATCH_EVERY_MS = 4000;

interface Guide {
    link: NewPairingLink | null;
}

interface Problem {
    word: 'failure' | 'unconfirmed' | 'unanswered';
    target?: number | 'add' | 'pending';
}

function outcome(fresh: Keyring | null, done: boolean, target?: Problem['target']): Problem | null {
    if (!fresh) {
        return { word: 'unconfirmed', target };
    }
    return done ? null : { word: 'failure', target };
}

export function Passkeys({ passkeys, link, reload }: Keyring & { reload: string[] }) {
    const { copy, locale } = useLocale();
    const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);
    const [removing, setRemoving] = useState<ListedPasskey | null>(null);
    const [guide, setGuide] = useState<Guide | null>(null);
    const [problem, setProblem] = useState<Problem | null>(null);
    const [focus, setFocus] = useState<string | null>(null);
    const only = passkeys.length === 1;
    const pending = link !== null;
    const shown = guide?.link?.id ?? null;
    const naming = guide !== null && shown === null;
    const watching = (pending || shown !== null || problem?.word === 'unconfirmed') && !naming;
    const { start, stop } = usePoll(
        WATCH_EVERY_MS,
        () => ({
            only: reload,
            onSuccess: (page) => {
                setProblem((known) => (known?.word === 'unconfirmed' ? null : known));
                closeSpent(page.props as unknown as Keyring, shown);
            },
        }),
        { autoStart: false },
    );
    useKeepFocusedFieldVisible();

    useEffect(() => {
        void refresh<Keyring>(reload).then((fresh) => setProblem(outcome(fresh, true)));
    }, [reload]);

    useEffect(() => {
        if (!watching) {
            return;
        }
        start();
        return stop;
    }, [watching, start, stop]);

    useLayoutEffect(() => {
        if (focus) {
            const target = editing && focus.startsWith('name-') ? null : document.getElementById(focus);
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: 'nearest' });
            setFocus(null);
        }
    }, [focus, editing]);

    async function settle() {
        const fresh = await refresh<Keyring>(reload);
        setProblem(outcome(fresh, true));
        return fresh;
    }

    function closeSpent(fresh: Keyring, link: number | null) {
        if (link !== null && fresh.link?.id !== link) {
            setGuide(null);
            setFocus('add-key');
        }
    }

    function begin(passkey?: ListedPasskey) {
        setProblem((known) => (known?.word === 'unconfirmed' ? known : null));
        setEditing(passkey ? { id: passkey.id, value: passkey.name ?? '' } : null);
    }

    async function rename(id: number, name?: string) {
        if (name === undefined) {
            begin();
            setFocus(`name-${id}`);
            return;
        }
        await send('put', `/account/passkeys/${id}`, { name });
        const fresh = await refresh<Keyring>(reload);
        const current = fresh?.passkeys.find((key) => key.id === id);
        setProblem(outcome(fresh, current?.name === name, id));
        if (!fresh || (current && current.name !== name)) return;
        setEditing((draft) => (draft === editing || (!current && draft?.id === id) ? null : draft));
        setFocus(current ? `name-${id}` : 'add-key');
    }

    async function remove() {
        if (!removing) {
            return;
        }
        const index = passkeys.findIndex((passkey) => passkey.id === removing.id);
        const neighbour = passkeys[index + 1] ?? passkeys[index - 1];
        await send('delete', `/account/passkeys/${removing.id}`);
        const fresh = await refresh<Keyring>(reload);
        const gone = !fresh?.passkeys.some((key) => key.id === removing.id);
        setProblem(outcome(fresh, gone));
        setRemoving(null);
        setFocus(fresh && gone && neighbour ? `name-${neighbour.id}` : 'add-key');
    }

    function keep() {
        setFocus(`remove-${removing?.id}`);
        setRemoving(null);
    }

    async function cancelLink() {
        if (!link) {
            return;
        }
        await send('delete', `/account/pairing-links/${link.id}`);
        const fresh = await refresh<Keyring>(reload);
        const gone = fresh?.link?.id !== link.id;
        setProblem(outcome(fresh, gone));
        if (fresh && gone) {
            setFocus('add-key');
        }
    }

    async function added(name: string) {
        const earlier = new Set(passkeys.map((passkey) => passkey.id));
        const fresh = await refresh<Keyring>(reload);
        const created = fresh?.passkeys.find((passkey) => !earlier.has(passkey.id) && passkey.name === name);
        setProblem(outcome(fresh, created !== undefined, 'add'));
        if (created) {
            setGuide(null);
            setFocus(`name-${created.id}`);
        }
    }

    async function linked(created: NewPairingLink) {
        setGuide((open) => open && { link: created });
        const fresh = await settle();
        if (fresh) {
            closeSpent(fresh, created.id);
        }
    }

    async function unclear() {
        const fresh = await refresh<Keyring>(reload);
        if (fresh?.link && fresh.link.id !== link?.id) {
            setGuide(null);
            setFocus('pending');
            setProblem({ word: 'unanswered', target: 'pending' });
        } else {
            setProblem(outcome(fresh, false, 'add'));
        }
    }

    async function closeGuide() {
        setFocus(shown === null ? 'add-key' : 'pending');
        setGuide(null);
        await settle();
    }

    const message = problem && (
        <Message problem className="mt-4">
            {copy[problem.word]}
        </Message>
    );

    return (
        <Section id="keys-title" icon="key" title={copy.passkeys}>
            <ul className="mt-1.5 ml-8">
                {passkeys.map((passkey) => (
                    <li
                        key={passkey.id}
                        className={cn(
                            'group/key relative flex items-center gap-1 py-3 max-md:py-2.5',
                            'border-[color-mix(in_srgb,var(--color-rule)_60%,white)] not-first:border-t',
                        )}
                    >
                        <div className={keyText}>
                            <strong className={cn(keyName, !passkey.name && nameless, hiddenWhileRenaming)}>
                                {passkey.name ?? copy.keyUnnamed}
                            </strong>
                            <Dotted
                                items={[created(passkey), used(passkey)]}
                                stacksOnPhone
                                className={keyDetail}
                                itemClassName="inline-block"
                            />
                            {editing?.id === passkey.id && (
                                <RenamePasskey
                                    passkey={passkey}
                                    value={editing.value}
                                    onChange={(value) => setEditing({ id: passkey.id, value: passkeyNameInput(value) })}
                                    onDone={(name) => rename(passkey.id, name)}
                                >
                                    {problem?.target === passkey.id && message}
                                </RenamePasskey>
                            )}
                        </div>
                        {passkey.name ? (
                            <IconButton
                                id={`name-${passkey.id}`}
                                icon="pencil"
                                label={fill(copy.renameKeyOf, { name: passkey.name })}
                                hint
                                variant="accent"
                                className={hiddenWhileRenaming}
                                iconClassName="size-[17px]"
                                onClick={() => begin(passkey)}
                            />
                        ) : (
                            <Button
                                id={`name-${passkey.id}`}
                                variant="link"
                                className={cn(
                                    'min-h-9 flex-none gap-[7px] rounded-small px-[11px]',
                                    'max-md:min-h-11 max-md:gap-1 max-md:px-1 max-md:text-[14px]',
                                    hiddenWhileRenaming,
                                )}
                                aria-label={fill(copy.nameKeyOf, { date: day(passkey.created_at, locale) })}
                                onClick={() => begin(passkey)}
                            >
                                <Icon name="pencil" className="size-[17px]" />
                                {copy.nameKey}
                            </Button>
                        )}
                        {!only && (
                            <IconButton
                                id={`remove-${passkey.id}`}
                                icon="trash"
                                label={
                                    passkey.name
                                        ? fill(copy.removeKeyOf, { name: passkey.name })
                                        : fill(copy.removeUnnamedKey, { date: day(passkey.created_at, locale) })
                                }
                                hint={passkey.name !== null}
                                variant="danger"
                                className={hiddenWhileRenaming}
                                iconClassName="size-[17px]"
                                aria-haspopup="dialog"
                                onClick={() => {
                                    begin();
                                    setRemoving(passkey);
                                }}
                            />
                        )}
                    </li>
                ))}
                {link && shown === null && (
                    <li
                        id="pending"
                        tabIndex={-1}
                        className={cn(
                            'relative mt-2 flex items-center gap-3 rounded-field py-2.5 pr-2.5 pl-3 outline-offset-2',
                            'border-[1.5px] border-dashed border-[color-mix(in_srgb,var(--color-sub)_45%,white)]',
                            'motion-safe:animate-[open_200ms_ease-out_both] max-md:flex-wrap',
                        )}
                    >
                        <Avatar icon="link" className="size-9 text-blue" iconClassName="size-[18px]" />
                        <div className={cn(keyText, 'max-md:mr-0 max-md:basis-[calc(100%-60px)]')}>
                            <strong className={keyName}>{copy.linkWaiting}</strong>
                            <time className={keyDetail} dateTime={link.expires_at}>
                                {fill(copy.linkExpires, { time: clock(link.expires_at) })}
                            </time>
                            {problem?.target === 'pending' && message}
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            className="max-md:w-full"
                            pendingAnnouncement={copy.cancelLink}
                            onClick={cancelLink}
                        >
                            {copy.cancelLink}
                        </Button>
                    </li>
                )}
            </ul>
            {only && <Callout className="mt-1.5 ml-8">{copy.onlyKey}</Callout>}
            <div className="mt-3.5 ml-8 flex gap-2">
                <Button
                    id="add-key"
                    className="min-w-0 flex-[1_1_0] scroll-my-2.5 gap-2 px-3"
                    aria-haspopup="dialog"
                    onClick={() => {
                        begin();
                        setGuide({ link: null });
                    }}
                >
                    <Icon name="add" className="size-[18px]" />
                    {copy.addKey}
                </Button>
            </div>
            {problem && (!problem.target || (typeof problem.target === 'number' && problem.target !== editing?.id)) && (
                <div className="ml-8">{message}</div>
            )}
            {removing && (
                <Dialog title={copy.removeKeyTitle} icon="key" clearsClose described onClose={keep}>
                    <DialogSubject>
                        <strong className={cn(dialogSubjectName, !removing.name && nameless)}>
                            {removing.name ?? copy.keyUnnamed}
                        </strong>
                        <Dotted
                            as="p"
                            items={[created(removing), used(removing)]}
                            className={dialogDetail}
                            itemClassName="inline-block"
                        />
                    </DialogSubject>
                    <DialogEffect>{copy.removeKeyBody}</DialogEffect>
                    <Choices label={copy.removeKey} onConfirm={remove} onCancel={keep} />
                </Dialog>
            )}
            {guide && (
                <AddPasskey
                    link={guide.link}
                    replacing={pending}
                    onLink={linked}
                    onAdded={added}
                    onUnclear={unclear}
                    onStep={() => setProblem(null)}
                    onClose={closeGuide}
                >
                    {problem?.target === 'add' && message}
                </AddPasskey>
            )}
        </Section>
    );

    function created(passkey: ListedPasskey) {
        return fill(copy.keyCreated, { date: day(passkey.created_at, locale) });
    }

    function used(passkey: ListedPasskey) {
        return passkey.last_used_at ? fill(copy.keyUsed, { date: day(passkey.last_used_at, locale) }) : copy.keyUnused;
    }
}

const keyText = 'mr-2 flex min-w-0 flex-1 flex-col items-start gap-px';
const keyName = 'text-[16px] leading-[1.35] font-semibold tracking-[-0.01em] wrap-anywhere max-md:text-balance';
const keyDetail = 'text-[14px] leading-[1.45] text-sub';
const nameless = 'font-medium text-sub';
const hiddenWhileRenaming = 'group-has-[[data-rename]]/key:invisible';
