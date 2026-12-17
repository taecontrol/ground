import type { ReactNode } from 'react';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';

export function Title({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
    return (
        <h1
            id={id}
            tabIndex={-1}
            className={cn(
                'text-[clamp(32px,4.4vw,48px)] leading-[1.07] font-semibold tracking-[-0.035em] outline-none',
                className,
            )}
        >
            {children}
        </h1>
    );
}

export function Domain({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <p
            className={cn(
                'mb-4 font-mono text-[16px] font-normal wrap-anywhere text-sky max-md:text-[15px]',
                className,
            )}
        >
            {children}
        </p>
    );
}

export function AddressHelp({ address }: { address: string }) {
    const { copy } = useLocale();
    const [before, after] = copy.wrongAddress.split('{address}');
    return (
        <>
            {before}
            <a className="font-semibold underline underline-offset-2" href={address}>
                {address}
            </a>
            {after}
        </>
    );
}
