import { usePoll } from '@inertiajs/react';
import { Button } from '@ui-sdk/react/button';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fill, useLocale } from '@/i18n/locale';
import { refresh, reread, send } from '@/lib/api';
import { clock, day } from '@/lib/dates';
import type { Keyring, ListedPasskey } from '@/types';
import { AddPasskey } from './AddPasskey';
import { Icon } from './Icon';
import { Message } from './Message';
import { KEYRING } from './PasskeyName';
import { RenamePasskey, type Renaming } from './RenamePasskey';
import { useKeepFocusedFieldVisible } from './Steps';
import { Choices, Task } from './Task';

const NOT_FOUND = 404;
const WATCH_EVERY_MS = 4000;

export function Passkeys({ passkeys, link }: Keyring) {
    const { copy, locale } = useLocale();
    const [editing, setEditing] = useState<number | null>(null);
    const [removing, setRemoving] = useState<ListedPasskey | null>(null);
    const [guide, setGuide] = useState<'steps' | 'link' | null>(null);
    const [problem, setProblem] = useState<'failure' | 'unconfirmed' | null>(null);
    const [focus, setFocus] = useState<string | null>(null);
    const { start, stop } = usePoll(WATCH_EVERY_MS, { only: KEYRING }, { autoStart: false });
    const shown = useRef(false);
    const only = passkeys.length === 1;
    const pending = link !== null;
    const watching = pending && guide !== 'steps';
    useKeepFocusedFieldVisible();

    useEffect(() => {
        if (!watching) {
            return;
        }
        start();
        return stop;
    }, [watching, start, stop]);

    useEffect(() => {
        if (guide !== 'link') {
            shown.current = false;
        } else if (pending) {
            shown.current = true;
        } else if (shown.current) {
            setGuide(null);
            setFocus('add-key');
        }
    }, [guide, pending]);

    useLayoutEffect(() => {
        if (focus) {
            const target = document.getElementById(focus);
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: 'nearest' });
            setFocus(null);
        }
    }, [focus]);

    async function settle(confirmed: boolean) {
        if (!confirmed) {
            setProblem((await reread()) ? 'failure' : 'unconfirmed');
        }
    }

    function begin() {
        setProblem(null);
        setEditing(null);
    }

    async function renamed(id: number, outcome: Renaming) {
        setEditing(null);
        setFocus(`name-${id}`);
        await settle(outcome !== 'failed');
    }

    async function remove() {
        if (!removing) {
            return;
        }
        const index = passkeys.findIndex((passkey) => passkey.id === removing.id);
        const neighbour = passkeys[index + 1] ?? passkeys[index - 1];
        const reply = await send('delete', `/account/passkeys/${removing.id}`);
        if (reply.ok) {
            await refresh(KEYRING);
        }
        setRemoving(null);
        setFocus(reply.ok && neighbour ? `name-${neighbour.id}` : 'add-key');
        await settle(reply.ok);
    }

    function keep() {
        setFocus(`remove-${removing?.id}`);
        setRemoving(null);
    }

    async function cancelLink() {
        if (!link) {
            return;
        }
        setProblem(null);
        const reply = await send('delete', `/account/pairing-links/${link.id}`);
        const settled = reply.ok || reply.status === NOT_FOUND;
        if (settled) {
            await refresh(KEYRING);
            setFocus('add-key');
        }
        await settle(settled);
    }

    async function added(confirmed: boolean) {
        const after = await refresh<Keyring>(KEYRING);
        const newest = after?.passkeys.at(-1);
        setGuide(null);
        if (after && newest && after.passkeys.length > passkeys.length) {
            setFocus(`name-${newest.id}`);
            return;
        }
        setFocus('add-key');
        setProblem(after && !confirmed ? 'failure' : 'unconfirmed');
    }

    async function unclear() {
        setGuide(null);
        setFocus('add-key');
        await settle(false);
    }

    function closeGuide() {
        setFocus(guide === 'link' ? 'pending' : 'add-key');
        setGuide(null);
    }

    return (
        <section className="keys" aria-labelledby="keys-title">
            <h2 id="keys-title">
                <Icon name="key" />
                {copy.passkeys}
            </h2>
            <ul>
                {passkeys.map((passkey) => (
                    <li key={passkey.id} className="key">
                        <div className="key-info">
                            <strong className={passkey.name ? undefined : 'nameless'}>
                                {passkey.name ?? copy.keyUnnamed}
                            </strong>
                            <span className="key-dates">
                                <span>{created(passkey)}</span>
                                <span>{used(passkey)}</span>
                            </span>
                            {editing === passkey.id && (
                                <RenamePasskey passkey={passkey} onDone={(outcome) => renamed(passkey.id, outcome)} />
                            )}
                        </div>
                        {passkey.name ? (
                            <button
                                id={`name-${passkey.id}`}
                                type="button"
                                className="tool"
                                aria-label={fill(copy.renameKeyOf, { name: passkey.name })}
                                title={fill(copy.renameKeyOf, { name: passkey.name })}
                                onClick={() => {
                                    begin();
                                    setEditing(passkey.id);
                                }}
                            >
                                <Icon name="pencil" />
                            </button>
                        ) : (
                            <button
                                id={`name-${passkey.id}`}
                                type="button"
                                className="name-it"
                                aria-label={fill(copy.nameKeyOf, { date: day(passkey.created_at, locale) })}
                                onClick={() => {
                                    begin();
                                    setEditing(passkey.id);
                                }}
                            >
                                <Icon name="pencil" />
                                {copy.nameKey}
                            </button>
                        )}
                        {!only && (
                            <button
                                id={`remove-${passkey.id}`}
                                type="button"
                                className="tool remove"
                                aria-haspopup="dialog"
                                aria-label={
                                    passkey.name
                                        ? fill(copy.removeKeyOf, { name: passkey.name })
                                        : fill(copy.removeUnnamedKey, { date: day(passkey.created_at, locale) })
                                }
                                title={passkey.name ? fill(copy.removeKeyOf, { name: passkey.name }) : undefined}
                                onClick={() => {
                                    begin();
                                    setRemoving(passkey);
                                }}
                            >
                                <Icon name="trash" />
                            </button>
                        )}
                    </li>
                ))}
                {link && guide !== 'link' && (
                    <li className="key waiting" id="pending" tabIndex={-1}>
                        <span className="slot">
                            <Icon name="link" />
                        </span>
                        <div className="key-info">
                            <strong>{copy.linkWaiting}</strong>
                            <time className="key-dates" dateTime={link.expires_at}>
                                {fill(copy.linkExpires, { time: clock(link.expires_at) })}
                            </time>
                        </div>
                        <Button className="action quiet" pendingAnnouncement={copy.cancelLink} onClick={cancelLink}>
                            {copy.cancelLink}
                        </Button>
                    </li>
                )}
            </ul>
            {only && (
                <p className="limit">
                    <Icon name="info" />
                    {copy.onlyKey}
                </p>
            )}
            <div className="ways">
                <button
                    id="add-key"
                    type="button"
                    className="action"
                    aria-haspopup="dialog"
                    onClick={() => {
                        begin();
                        setGuide('steps');
                    }}
                >
                    <Icon name="add" />
                    {copy.addKey}
                </button>
            </div>
            {problem && <Message problem>{copy[problem]}</Message>}
            {removing && (
                <Task kind="remove" title={copy.removeKeyTitle} icon="key" described onClose={keep}>
                    <div className="subject">
                        <strong className={removing.name ? undefined : 'nameless'}>
                            {removing.name ?? copy.keyUnnamed}
                        </strong>
                        <p className="link-dates">
                            <span>{created(removing)}</span>
                            <span>{used(removing)}</span>
                        </p>
                    </div>
                    <p id="effect">{copy.removeKeyBody}</p>
                    <Choices label={copy.removeKey} onConfirm={remove} onCancel={keep} />
                </Task>
            )}
            {guide && (
                <AddPasskey
                    replacing={pending}
                    onLink={() => setGuide('link')}
                    onAdded={added}
                    onUnclear={unclear}
                    onClose={closeGuide}
                />
            )}
        </section>
    );

    function created(passkey: ListedPasskey) {
        return fill(copy.keyCreated, { date: day(passkey.created_at, locale) });
    }

    function used(passkey: ListedPasskey) {
        return passkey.last_used_at ? fill(copy.keyUsed, { date: day(passkey.last_used_at, locale) }) : copy.keyUnused;
    }
}
