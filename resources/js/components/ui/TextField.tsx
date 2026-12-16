import { Field, FieldControl, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const controls = {
    inside: cn(
        'block w-full scroll-my-[60px] rounded-field border border-sub px-3.5 py-[11px] text-[17px] caret-blue',
        'focus:outline-[3px] focus:outline-offset-2 focus:outline-blue aria-invalid:border-red',
    ),
    outside: cn(
        'block w-full rounded-field border-2 border-[#c0d4ff] bg-field px-[17px] py-[13px]',
        'scroll-my-24 text-[22px] font-medium text-white caret-white shadow-[inset_0_2px_4px_#12247055]',
        'focus:outline-[3px] focus:outline-offset-[3px] focus:outline-[#b7eaff]',
        'aria-invalid:border-[#ff8f9d] aria-invalid:shadow-[inset_0_-2px_#ff8f9d,inset_0_2px_4px_#12247055]',
        'max-md:text-[20px]',
    ),
};

const errors = {
    inside: 'text-[15px] text-red',
    outside: 'text-[#ffd6da]',
};

interface Props {
    name: string;
    label?: ReactNode;
    labelledBy?: string;
    type?: 'text' | 'email';
    surface?: keyof typeof controls;
    autoComplete: string;
    maxLength: number;
    value: string;
    error: string | null;
    help?: string;
    className?: string;
    errorClassName?: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
}

export function TextField({
    name,
    label,
    labelledBy,
    type = 'text',
    surface = 'inside',
    autoComplete,
    maxLength,
    value,
    error,
    help,
    className,
    errorClassName,
    onChange,
    onSubmit,
}: Props) {
    return (
        <Field className={cn('text-left', className)} name={name} invalid={error !== null}>
            {label && <FieldLabel className="mb-2 block font-semibold">{label}</FieldLabel>}
            <FieldControl
                id={name}
                type={type}
                required
                className={controls[surface]}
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
                <FieldError
                    className={cn(
                        'mt-2.5 flex items-center gap-[9px] text-left font-medium',
                        "before:size-5 before:flex-none before:rounded-full before:bg-[#d42a48] before:content-['!'_/_'']",
                        'before:text-center before:text-[14px] before:leading-5 before:font-extrabold before:text-white',
                        errors[surface],
                        errorClassName,
                    )}
                    role="alert"
                    match
                >
                    <span>{error}</span>
                </FieldError>
            )}
            {help && (
                <FieldDescription
                    className={cn(
                        'mt-3.5 text-[16px] leading-[1.45] text-sky',
                        'max-md:mt-2.5 max-md:leading-[1.5] max-md:tracking-[0.01em]',
                    )}
                >
                    {help}
                </FieldDescription>
            )}
        </Field>
    );
}
