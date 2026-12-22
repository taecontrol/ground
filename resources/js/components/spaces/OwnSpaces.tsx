import { Link, usePage } from '@inertiajs/react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/i18n/locale';
import { forgetPlacesInSpaces, useKeptPlace } from '@/lib/keptPlace';
import type { SharedProps } from '@/types';
import { spaceRow, SpaceRowText } from './SpaceRow';

export function OwnSpaces() {
    const { copy } = useLocale();
    const spaces = usePage<SharedProps>().props.spaces ?? [];
    useEffect(forgetPlacesInSpaces, []);
    const pane = useRef<HTMLDivElement>(null);
    useKeptPlace(pane, 'spaces');

    return (
        <div ref={pane} className="min-h-0 flex-1 overflow-y-auto">
            <section className="mx-auto flex w-full max-w-[684px] flex-col px-7 py-5 max-md:px-4 max-md:py-1.5">
                <header className="flex items-center justify-between gap-3 max-md:min-h-12">
                    <h1 className="outline-none max-md:text-[24px]">{copy.spaces}</h1>
                    <Button variant="link" href="/spaces/new" over>
                        <Icon name="add" />
                        {copy.createSpace}
                    </Button>
                </header>
                <ul className="mt-1.5 divide-y divide-rule/65">
                    {spaces.map((space) => (
                        <li key={space.id}>
                            <Link href={`/spaces/${space.id}`} as="button" className={spaceRow}>
                                <SpaceRowText space={space} />
                            </Link>
                        </li>
                    ))}
                </ul>
                <Button variant="plain" href="/spaces" over className="mt-2 w-full px-1 text-blue">
                    <Icon name="find" />
                    {copy.browseSpaces}
                </Button>
            </section>
        </div>
    );
}
