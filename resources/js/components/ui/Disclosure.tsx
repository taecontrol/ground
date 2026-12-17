import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function Disclosure({ label, children }: { label: string; children: ReactNode }) {
    return (
        <details className="group/disclosure">
            <summary className="-ml-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-small px-2 font-semibold hover:bg-field [&::-webkit-details-marker]:hidden">
                <Icon name="expand" className="group-open/disclosure:rotate-180" />
                {label}
            </summary>
            {children}
        </details>
    );
}
