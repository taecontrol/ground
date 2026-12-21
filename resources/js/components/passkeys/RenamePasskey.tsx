import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogActions } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { TextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { NAME_LIMIT, nameProblem } from '@/lib/passkeys';
import { usePhoneWidth } from '@/lib/viewport';
import type { ListedPasskey } from '@/types';

interface Props {
    passkey: ListedPasskey;
    value: string;
    onChange: (value: string) => void;
    children: ReactNode;
    onDone: (name?: string) => Promise<void>;
}

export function RenamePasskey({ passkey, value, onChange, onDone, children }: Props) {
    const { copy } = useLocale();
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
            await onDone();
            return;
        }
        saving.current = true;
        await onDone(name);
        saving.current = false;
    }

    if (inDialog) {
        return (
            <Dialog
                title={passkey.name ? copy.renameKey : copy.nameThisKey}
                align="start"
                onClose={() => void onDone()}
            >
                <TextField
                    name={id}
                    label={<span className="sr-only">{copy.keyName}</span>}
                    className="mt-5"
                    autoComplete="off"
                    maxLength={2 * NAME_LIMIT}
                    value={value}
                    error={issue ? copy[issue] : null}
                    onChange={onChange}
                    onSubmit={save}
                />
                {children}
                <DialogActions className="mt-[19px]">
                    <Button variant="ghost" onClick={() => void onDone()}>
                        {copy.cancel}
                    </Button>
                    <Button variant="primary" pendingAnnouncement={copy.save} onClick={save}>
                        {copy.save}
                    </Button>
                </DialogActions>
            </Dialog>
        );
    }

    return (
        <>
            <div
                data-rename
                className="absolute top-1.5 right-0 -left-[9px] grid grid-cols-[minmax(0,1fr)_36px_36px] items-center gap-1"
                onKeyDown={(event) => {
                    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void onDone();
                    }
                }}
            >
                <input
                    id={id}
                    className={cn(
                        'h-7 min-h-7 w-[calc(100%-8px)] min-w-0 rounded-small bg-sky px-[9px]',
                        'text-[16px] font-semibold tracking-[-0.01em] caret-blue focus:outline-none',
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
                    onChange={(event) => onChange(event.currentTarget.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            void save();
                        }
                    }}
                />
                {issue && (
                    <p
                        className="absolute top-[31px] right-11 text-[14px] leading-[1.4] font-medium text-red"
                        role="alert"
                        id={`${id}-message`}
                    >
                        {copy[issue]}
                    </p>
                )}
                <IconButton
                    icon="check"
                    label={copy.save}
                    hint
                    className={cn(inlineTool, 'text-blue')}
                    onClick={save}
                />
                <IconButton
                    icon="close"
                    label={copy.cancel}
                    hint
                    className={inlineTool}
                    onClick={() => void onDone()}
                />
            </div>
            {children}
        </>
    );
}

const inlineTool = 'size-auto min-h-8 border border-transparent';
