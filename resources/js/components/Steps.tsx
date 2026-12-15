import { useEffect, useState } from 'react';
import { fill, useLocale } from '@/i18n/locale';
import { Email } from './Email';
import { Icon } from './Icon';
import { Message } from './Message';
import { PrimaryButton } from './PrimaryButton';

export function Position({ number, total }: { number: number; total: number }) {
    const { copy } = useLocale();

    return (
        <p className="position">
            <span className="sr">{copy.step} </span>
            {fill(copy.count, { n: String(number), total: String(total) })}
        </p>
    );
}

export function BackLink({ onPress }: { onPress: () => void }) {
    const { copy } = useLocale();

    return (
        <button type="button" className="back-link" onClick={onPress}>
            <Icon name="back" />
            {copy.back}
        </button>
    );
}

interface PasskeyStepProps {
    number: number;
    total: number;
    name: string;
    email: string;
    register: () => Promise<boolean>;
    back: () => void;
}

export function PasskeyStep({ number, total, name, email, register, back }: PasskeyStepProps) {
    const { copy } = useLocale();
    const [cancelled, setCancelled] = useState(false);

    async function create() {
        setCancelled(false);
        if (!(await register())) {
            setCancelled(true);
        }
    }

    return (
        <section className="pass split">
            <div className="owner">
                <Position number={number} total={total} />
                <h1>{copy.keyTitle}</h1>
                <div className="person">
                    <strong>{name}</strong>
                    <Email address={email} />
                </div>
            </div>
            <div className="confirmation">
                <div className="note">
                    <Icon name="eye" />
                    <p className="disclosure">{copy.operatorAccess}</p>
                </div>
                <div className="note">
                    <Icon name="device" />
                    <p className="prompt">{copy.split}</p>
                </div>
                <PrimaryButton
                    label={copy.register}
                    icon="key"
                    describedBy={cancelled ? 'passkey-error' : undefined}
                    onPress={create}
                />
                {cancelled && (
                    <Message problem id="passkey-error">
                        {copy.cancelled}
                    </Message>
                )}
                <BackLink onPress={back} />
            </div>
        </section>
    );
}

export function useKeepFocusedFieldVisible() {
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) {
            return;
        }
        const reveal = () => {
            const focused = document.activeElement;
            if (focused instanceof HTMLInputElement) {
                focused.scrollIntoView({ block: 'center' });
            }
        };
        viewport.addEventListener('resize', reveal);
        return () => viewport.removeEventListener('resize', reveal);
    }, []);
}
