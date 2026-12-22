import { Field, FieldControl, FieldDescription, FieldLabel } from '@ui-sdk/react/field';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const fieldFocus =
    'focus:outline-blue aria-invalid:border-red max-md:focus:not-aria-invalid:border-transparent max-md:focus:outline-2 max-md:focus:outline-offset-0 md:focus:outline-3 md:focus:outline-offset-2';

const controls = {
    inside: cn(
        'block w-full scroll-my-[60px] rounded-field border border-sub px-3.5 py-[11px] text-[17px] caret-blue',
        fieldFocus,
    ),
    outside: cn(
        'block w-full rounded-field border-2 border-[#c0d4ff] bg-field px-[17px] py-[13px]',
        'scroll-my-24 text-[22px] font-medium text-white caret-white shadow-[inset_0_2px_4px_#12247055]',
        'focus:outline-[#b7eaff] max-md:focus:outline-2 max-md:focus:-outline-offset-2 md:focus:outline-3 md:focus:outline-offset-[3px]',
        'aria-invalid:border-[#ff8f9d] aria-invalid:shadow-[inset_0_-2px_#ff8f9d,inset_0_2px_4px_#12247055]',
        'max-md:text-[20px] short:py-2',
    ),
};

const errors = {
    inside: 'text-[15px] text-red',
    outside: 'text-[#ffd6da] before:bg-blush before:text-red',
};

export const fieldProblem = cn(
    'mt-2.5 flex items-center gap-[9px] text-left font-medium',
    "before:size-5 before:flex-none before:rounded-full before:bg-[#d42a48] before:content-['!'_/_'']",
    'before:text-center before:text-[14px] before:leading-5 before:font-extrabold before:text-white',
);

export const fieldProblemInside = cn(fieldProblem, errors.inside);

interface Props {
    name: string;
    label?: ReactNode;
    labelledBy?: string;
    type?: 'text' | 'email';
    surface?: keyof typeof controls;
    autoComplete: string;
    maxLength: number;
    optional?: boolean;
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
    optional = false,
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
            {label && (
                <FieldLabel className={cn('mb-2 block font-semibold', surface === 'outside' && 'shallow:mb-0')}>
                    {label}
                </FieldLabel>
            )}
            <FieldControl
                id={name}
                type={type}
                required={!optional}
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
                <FieldDescription
                    className={cn(
                        fieldProblem,
                        errors[surface],
                        surface === 'outside' && 'shallow:col-span-full',
                        errorClassName,
                    )}
                    role="alert"
                >
                    <span>{error}</span>
                </FieldDescription>
            )}
            {help && !error && (
                <FieldDescription
                    className={cn(
                        'mt-3.5 text-[16px] leading-[1.45] text-sky',
                        'max-md:mt-2.5 max-md:leading-[1.5] max-md:tracking-[0.01em] short:max-md:mt-2 short:max-md:leading-[1.35] shallow:col-span-full',
                    )}
                >
                    {help}
                </FieldDescription>
            )}
        </Field>
    );
}

export function InlineTextField({ error, ...props }: ComponentProps<'input'> & { error: string | null }) {
    const id = useId();
    return (
        <>
            <input
                type="text"
                aria-invalid={!!error}
                aria-describedby={error ? id : undefined}
                className="block min-h-[30px] w-full border-b border-rule text-[16px] leading-5 font-semibold caret-blue placeholder:text-sub aria-invalid:border-red max-md:rounded-small max-md:px-1.5 max-md:focus:outline-2 max-md:focus:outline-blue max-md:focus:not-aria-invalid:border-transparent md:focus:border-blue md:focus:outline-none"
                {...props}
            />
            {error && (
                <p id={id} role="alert" className="mt-1.5 text-red">
                    {error}
                </p>
            )}
        </>
    );
}
