import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogActions } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { TextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { NAME_LIMIT, nameProblem } from '@/lib/passkeys';
import { usePhoneWidth } from '@/lib/viewport';
import type { ListedPasskey } from '@/types';

export type Renaming = 'saved' | 'kept' | 'failed';

interface Props {
    passkey: ListedPasskey;
    onDone: (outcome: Renaming) => Promise<void>;
}

export function RenamePasskey({ passkey, onDone }: Props) {
    const { copy } = useLocale();
    const [value, setValue] = useState(passkey.name ?? '');
    const [checked, setChecked] = useState(false);
    const saving = useRef(false);
    const opened = useRef(false);
    const inDialog = usePhoneWidth();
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
            await onDone('kept');
            return;
        }
        saving.current = true;
        const reply = await send('put', `/account/passkeys/${passkey.id}`, { name });
        await onDone(reply.ok ? 'saved' : 'failed');
    }

    if (inDialog) {
        return (
            <Dialog
                title={passkey.name ? copy.renameKey : copy.nameThisKey}
                align="start"
                onClose={() => void onDone('kept')}
            >
                <TextField
                    name={id}
                    label={<span className="sr-only">{copy.keyName}</span>}
                    className="mt-5"
                    autoComplete="off"
                    maxLength={2 * NAME_LIMIT}
                    value={value}
                    error={issue ? copy[issue] : null}
                    onChange={setValue}
                    onSubmit={save}
                />
                <DialogActions className="mt-[19px]">
                    <Button variant="primary" size="lg" pendingAnnouncement={copy.save} onClick={save}>
                        {copy.save}
                    </Button>
                    <Button variant="ghost" size="lg" onClick={() => void onDone('kept')}>
                        {copy.cancel}
                    </Button>
                </DialogActions>
            </Dialog>
        );
    }

    return (
        <div
            data-rename
            className="absolute top-1.5 right-0 -left-[9px] grid grid-cols-[minmax(0,1fr)_36px_36px] items-center gap-1"
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void onDone('kept');
                }
            }}
        >
            <input
                id={id}
                className={cn(
                    'h-7 min-h-7 w-[calc(100%-8px)] min-w-0 rounded-small bg-sky px-[9px]',
                    'text-[16px] font-[560] tracking-[-0.01em] caret-blue focus:outline-none',
                    'aria-invalid:outline aria-invalid:-outline-offset-1 aria-invalid:outline-red aria-invalid:outline-solid',
                )}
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
                <p
                    className="absolute top-[31px] right-11 text-[14px] leading-[1.4] font-[510] text-red"
                    role="alert"
                    id={`${id}-message`}
                >
                    {copy[issue]}
                </p>
            )}
            <IconButton icon="check" label={copy.save} hint className={cn(inlineTool, 'text-blue')} onClick={save} />
            <IconButton
                icon="close"
                label={copy.cancel}
                hint
                className={inlineTool}
                onClick={() => void onDone('kept')}
            />
        </div>
    );
}

const inlineTool = 'size-auto min-h-8 border border-transparent';
