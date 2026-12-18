import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Card } from '@/types';
import { useLocale } from '@/i18n/locale';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';

export type ReferenceEdit = { text: string; error?: string };

type Attempt = ReferenceEdit & { base: Card };
type Failures = Record<number, Attempt>;

export const Refusals = createContext<{
    failures: Failures;
    record: (number: number, failure: Attempt | null) => void;
} | null>(null);

export function ReferenceErrors({ children }: { children: ReactNode }) {
    const [failures, setFailures] = useState<Failures>({});
    function record(number: number, failure: Attempt | null) {
        setFailures((current) => {
            if (!failure && !current[number]) return current;
            const next = { ...current };
            if (failure) next[number] = failure;
            else delete next[number];
            return next;
        });
    }
    return <Refusals value={{ failures, record }}>{children}</Refusals>;
}

export function useReferenceEdit(number: number) {
    const errors = useContext(Refusals);
    const [local, setLocal] = useState<Attempt | null>(null);
    const failure = errors?.failures[number];
    function update(next: Attempt | null) {
        if (errors && next?.error && next.base.value) {
            errors.record(number, next);
            setLocal(null);
        } else {
            if (failure) errors?.record(number, null);
            setLocal(next);
        }
    }
    return [local ?? failure ?? null, update] as const;
}

interface Props {
    value: string | null;
    edit: ReferenceEdit | null;
    onEdit: (edit: ReferenceEdit | null) => void;
    onSave?: (text: string) => void;
}

export function CardReference({ value, edit, onEdit, onSave }: Props) {
    const { copy } = useLocale();
    const text = edit?.text ?? value ?? '';
    const error = edit?.error;

    function finish() {
        if (!edit || error) return;
        const trimmed = text.trim();
        if (trimmed === (value ?? '')) {
            onEdit(null);
        } else if (new TextEncoder().encode(trimmed).length > 2048 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(trimmed)) {
            onEdit({ text, error: copy.invalidReference });
        } else {
            onSave?.(trimmed);
        }
    }

    return (
        <>
            <dt className="text-sub">{copy.cardReference}</dt>
            <dd className="min-w-0">
                <div
                    className={cn(
                        'flex min-h-10 items-center gap-2 rounded-button px-2.5 text-[15px] font-medium max-md:min-h-11',
                        onSave && 'focus-within:outline-2 focus-within:outline-blue hover:bg-tint',
                        error && 'outline-2 outline-red',
                    )}
                >
                    <Icon name="link" className="mx-0.5 size-5 text-sub" />
                    {onSave ? (
                        <input
                            id="card-reference"
                            type="text"
                            autoComplete="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            className="min-h-10 min-w-0 flex-1 text-ink outline-none placeholder:text-sub max-md:text-[16px]"
                            aria-label={copy.cardReference}
                            placeholder={copy.noReference}
                            aria-invalid={!!error}
                            aria-describedby={error ? 'reference-error' : undefined}
                            value={text}
                            onChange={(e) => onEdit({ text: e.target.value })}
                            onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return;
                                if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    onEdit(null);
                                } else if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                }
                            }}
                            onBlur={finish}
                        />
                    ) : (
                        <span className="min-w-0 wrap-anywhere">{value || copy.noReference}</span>
                    )}
                </div>
                {error && (
                    <p id="reference-error" role="alert" className="px-2.5 py-1 text-red">
                        {error}
                    </p>
                )}
            </dd>
        </>
    );
}
