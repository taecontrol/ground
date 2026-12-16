import { Button } from '@ui-sdk/react/button';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from '@/i18n/locale';
import { refresh, send } from '@/lib/api';
import type { ListedPasskey } from '@/types';
import { Icon } from './Icon';
import { KEYRING, NAME_LIMIT, nameProblem } from './PasskeyName';
import { Task } from './Task';
import { TextField } from './TextField';

const PHONE = '(max-width: 820px)';

function watchWidth(notify: () => void) {
    const phone = window.matchMedia(PHONE);
    phone.addEventListener('change', notify);
    return () => phone.removeEventListener('change', notify);
}

export type Renaming = 'saved' | 'kept' | 'failed';

interface Props {
    passkey: ListedPasskey;
    onDone: (outcome: Renaming) => void;
}

export function RenamePasskey({ passkey, onDone }: Props) {
    const { copy } = useLocale();
    const [value, setValue] = useState(passkey.name ?? '');
    const [checked, setChecked] = useState(false);
    const saving = useRef(false);
    const opened = useRef(false);
    const inDialog = useSyncExternalStore(
        watchWidth,
        () => window.matchMedia(PHONE).matches,
        () => false,
    );
    const issue = checked ? nameProblem(value) : null;
    const id = inDialog ? 'passkey-name' : `field-${passkey.id}`;

    useLayoutEffect(() => {
        const input = document.getElementById(id) as HTMLInputElement | null;
        if (!input) {
            return;
        }
        input.focus({ preventScroll: true });
        if (opened.current) {
            input.setSelectionRange(input.value.length, input.value.length);
        } else {
            input.select();
            input.scrollLeft = 0;
            opened.current = true;
        }
    }, [id]);

    async function save() {
        if (saving.current) {
            return;
        }
        if (nameProblem(value)) {
            setChecked(true);
            document.getElementById(id)?.focus({ preventScroll: true });
            return;
        }
        const name = value.trim();
        if (name === passkey.name) {
            onDone('kept');
            return;
        }
        saving.current = true;
        const reply = await send('put', `/account/passkeys/${passkey.id}`, { name });
        if (reply.ok) {
            await refresh(KEYRING);
        }
        onDone(reply.ok ? 'saved' : 'failed');
    }

    if (inDialog) {
        return (
            <Task kind="manage" title={passkey.name ? copy.renameKey : copy.nameThisKey} onClose={() => onDone('kept')}>
                <TextField
                    name={id}
                    label={<span className="sr">{copy.keyName}</span>}
                    autoComplete="off"
                    maxLength={2 * NAME_LIMIT}
                    value={value}
                    error={issue ? copy[issue] : null}
                    onChange={setValue}
                    onSubmit={save}
                />
                <div className="choices">
                    <Button className="action blue" pendingAnnouncement={copy.save} onClick={save}>
                        {copy.save}
                    </Button>
                    <button type="button" className="action cancel" onClick={() => onDone('kept')}>
                        {copy.cancel}
                    </button>
                </div>
            </Task>
        );
    }

    return (
        <div
            className="rename"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    onDone('kept');
                }
            }}
        >
            <input
                id={id}
                autoComplete="off"
                type="text"
                enterKeyHint="done"
                maxLength={2 * NAME_LIMIT}
                value={value}
                aria-label={copy.keyName}
                aria-invalid={!!issue}
                aria-describedby={issue ? `${id}-message` : undefined}
                onChange={(event) => setValue(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void save();
                    }
                }}
            />
            {issue && (
                <p className="rename-error" role="alert" id={`${id}-message`}>
                    {copy[issue]}
                </p>
            )}
            <Button className="action blue" aria-label={copy.save} title={copy.save} onClick={save}>
                <Icon name="check" />
            </Button>
            <button
                type="button"
                className="action cancel"
                aria-label={copy.cancel}
                title={copy.cancel}
                onClick={() => onDone('kept')}
            >
                <Icon name="close" />
            </button>
        </div>
    );
}
