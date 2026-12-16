import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { DialogActions } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { NAME_LIMIT, nameProblem } from '@/lib/passkeys';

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
                label={<span className="sr-only">{copy.keyName}</span>}
                className="mt-5"
                autoComplete="off"
                maxLength={2 * NAME_LIMIT}
                value={value}
                error={checked && issue ? copy[issue] : null}
                onChange={onChange}
                onSubmit={submit}
            />
            <DialogActions className="mt-[19px]">
                <Button variant="primary" size="lg" pendingAnnouncement={action} onClick={submit}>
                    {action}
                </Button>
                <Back onPress={onBack} />
            </DialogActions>
        </>
    );
}

export function Back({ onPress }: { onPress: () => void }) {
    const { copy } = useLocale();

    return (
        <Button variant="ghost" size="lg" onClick={() => onPress()}>
            <Icon name="back" />
            {copy.back}
        </Button>
    );
}
