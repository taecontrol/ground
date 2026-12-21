import { Head, usePage } from '@inertiajs/react';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Drawing, LandingStack } from '@/components/brand/Drawings';
import { EntranceName } from '@/components/outside/Entrance';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { cn } from '@/lib/cn';
import { announceArrival, leave, prefersMotion } from '@/lib/motion';
import { openWhatWasAsked, reachable } from '@/lib/offline';
import { useVisiblePoll } from '@/lib/useVisiblePoll';
import type { SharedProps } from '@/types';

const LANDING_MS = 970;
const READING_MS = 500;

export default function Offline() {
    const name = usePage<SharedProps>().props.community ?? 'Ground';
    const { copy } = useLocale();
    const outside = useRef<HTMLDivElement>(null);
    const [returning, setReturning] = useState(false);
    const [attempt, retry] = useReducer((count: number) => count + 1, 0);

    useEffect(() => {
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, []);

    useVisiblePoll('network', attempt, reachable, (back) => {
        setReturning(back);
        return !back;
    });

    useEffect(() => {
        if (!returning) return;
        const landed = window.setTimeout(
            async () => {
                await leave(outside.current);
                announceArrival();
                openWhatWasAsked();
            },
            prefersMotion() ? LANDING_MS : READING_MS,
        );
        return () => window.clearTimeout(landed);
    }, [returning]);

    return (
        <Outside scene="return" ref={outside}>
            <Head title={`${copy.offline} · Ground`} />
            <section className="w-[min(100%,640px)] flex-none">
                <Drawing>
                    <LandingStack landed={returning} className="w-[176px] text-white max-md:w-[156px]" />
                </Drawing>
                <EntranceName>{name}</EntranceName>
                <p
                    role="status"
                    className={cn(
                        'mx-auto mt-5 flex w-fit items-center gap-3 text-[21px] font-semibold text-white max-md:text-[19px]',
                        "before:size-2.5 before:flex-none before:rounded-full before:content-['']",
                        returning
                            ? 'before:bg-mint'
                            : 'before:bg-amber before:shadow-[0_0_0_5px] before:shadow-amber/20 motion-safe:before:animate-[approval-halo_2.4s_ease-in-out_infinite]',
                    )}
                >
                    {returning ? copy.openingGround : copy.offline}
                </p>
                <p className={cn('mt-2 text-[17px] text-balance text-sky', returning && 'invisible')}>
                    {copy.opensWithNetwork}
                </p>
            </section>
        </Outside>
    );
}
