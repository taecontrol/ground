import { Button } from '@ui-sdk/react/button';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { Icon, type IconName } from './Icon';

interface Props {
    kind: 'manage' | 'invite' | 'revoke' | 'remove' | 'leave';
    title: string;
    icon?: IconName;
    described?: boolean;
    staysOpen?: boolean;
    onClose: () => void;
    children: ReactNode;
}

export function Task({ kind, title, icon, described = false, staysOpen = false, onClose, children }: Props) {
    const { copy } = useLocale();
    const dialog = useRef<HTMLDialogElement>(null);

    useLayoutEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);

    useLayoutEffect(() => {
        dialog.current?.querySelector('h2')?.focus({ preventScroll: true });
    }, [kind]);

    return (
        <dialog
            className={`task ${kind}`}
            ref={dialog}
            aria-labelledby="purpose"
            aria-describedby={described ? 'effect' : undefined}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === dialog.current && !staysOpen) {
                    onClose();
                }
            }}
        >
            <div className="task-body">
                {icon && (
                    <span className="initials">
                        <Icon name={icon} />
                    </span>
                )}
                <h2 id="purpose" tabIndex={-1}>
                    {title}
                </h2>
                <button type="button" className="dismiss" aria-label={copy.close} onClick={onClose}>
                    <Icon name="close" />
                </button>
                {children}
            </div>
        </dialog>
    );
}

export function Choices({
    label,
    onConfirm,
    onCancel,
}: {
    label: string;
    onConfirm: () => Promise<void>;
    onCancel: () => void;
}) {
    const { copy } = useLocale();

    return (
        <div className="choices">
            <Button className="action red" pendingAnnouncement={label} onClick={onConfirm}>
                {label}
            </Button>
            <button type="button" className="action cancel" onClick={onCancel}>
                {copy.cancel}
            </button>
        </div>
    );
}

export function Initials({ name }: { name: string }) {
    return (
        <span className="initials" aria-hidden="true">
            {name
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join('')}
        </span>
    );
}
