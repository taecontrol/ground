import { Button } from '@ui-sdk/react/button';
import { useLayoutEffect, useState } from 'react';
import { useLocale } from '@/i18n/locale';
import { Icon } from './Icon';
import { TextField } from './TextField';

export const NAME_LIMIT = 60;

export const KEYRING = ['passkeys', 'link'];

export function nameProblem(value: string): 'keyNameRequired' | 'keyNameLimit' | null {
    const name = value.trim();
    if (!name) {
        return 'keyNameRequired';
    }
    return Array.from(name).length > NAME_LIMIT ? 'keyNameLimit' : null;
}

interface Props {
    value: string;
    action: string;
    onChange: (value: string) => void;
    onSave: () => Promise<void> | void;
    onBack: () => void;
}

export function NameField({ value, action, onChange, onSave, onBack }: Props) {
    const { copy } = useLocale();
    const [checked, setChecked] = useState(false);
    const issue = nameProblem(value);

    async function submit() {
        if (issue) {
            setChecked(true);
            document.getElementById('passkey-name')?.focus({ preventScroll: true });
            return;
        }
        await onSave();
    }

    return (
        <>
            <TextField
                name="passkey-name"
                label={<span className="sr">{copy.keyName}</span>}
                autoComplete="off"
                maxLength={2 * NAME_LIMIT}
                value={value}
                error={checked && issue ? copy[issue] : null}
                onChange={onChange}
                onSubmit={submit}
            />
            <div className="choices">
                <Button className="action blue" pendingAnnouncement={action} onClick={submit}>
                    {action}
                </Button>
                <Back onPress={onBack} />
            </div>
        </>
    );
}

export function Back({ onPress }: { onPress: () => void }) {
    const { copy } = useLocale();

    return (
        <button type="button" className="action cancel" onClick={onPress}>
            <Icon name="back" />
            {copy.back}
        </button>
    );
}

export function useTaskFocus(view: string) {
    useLayoutEffect(() => {
        const field = document.querySelector<HTMLInputElement>('.task input');
        const target = field ?? document.getElementById('purpose');
        target?.focus({ preventScroll: true });
        field?.select();
        target?.closest('dialog')?.scrollTo(0, 0);
    }, [view]);
}
