import { forwardRef, type ReactNode } from 'react';
import { Brand } from '@/components/Brand';
import { Plates } from '@/components/Drawings';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { NOBODY, useHistoryOf } from '@/lib/history';

interface Props {
    scene: 'start' | 'steps' | 'return';
    brand?: ReactNode;
    children: ReactNode;
}

export const Outside = forwardRef<HTMLDivElement, Props>(function Outside({ scene, brand, children }, ref) {
    useHistoryOf(NOBODY);

    return (
        <div className={`ground outside ${scene}`} ref={ref}>
            <Plates />
            <header>
                {brand === undefined ? <Brand /> : brand}
                <LanguageSwitch />
            </header>
            <main tabIndex={-1}>{children}</main>
        </div>
    );
});
