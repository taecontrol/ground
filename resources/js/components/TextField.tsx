import { Field, FieldControl, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field';
import type { ReactNode } from 'react';

interface Props {
    name: string;
    label?: ReactNode;
    labelledBy?: string;
    type?: 'text' | 'email';
    autoComplete: string;
    maxLength: number;
    value: string;
    error: string | null;
    help?: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
}

export function TextField({
    name,
    label,
    labelledBy,
    type = 'text',
    autoComplete,
    maxLength,
    value,
    error,
    help,
    onChange,
    onSubmit,
}: Props) {
    return (
        <Field className="field" name={name} invalid={error !== null}>
            {label && <FieldLabel>{label}</FieldLabel>}
            <FieldControl
                id={name}
                type={type}
                required
                autoComplete={autoComplete}
                maxLength={maxLength}
                aria-labelledby={labelledBy}
                value={value}
                onChange={(event) => onChange(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        onSubmit();
                    }
                }}
            />
            {error !== null && (
                <FieldError className="issue" role="alert" match>
                    <span>{error}</span>
                </FieldError>
            )}
            {help && <FieldDescription className="help">{help}</FieldDescription>}
        </Field>
    );
}
