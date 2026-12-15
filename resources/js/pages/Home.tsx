import { Head, Link, usePage } from '@inertiajs/react';
import { Stack } from '@/components/Drawings';
import { Icon } from '@/components/Icon';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { SharedProps } from '@/types';

export default function Home() {
    const { copy } = useLocale();
    const page = usePage<SharedProps>();
    const welcome = page.flash.welcome === true;
    const heading = welcome ? fill(copy.welcome, { community: page.props.community ?? '' }) : copy.empty;

    return (
        <Inside>
            <Head title={`${heading} · Ground`} />
            <section className="empty">
                <div className="drawing">
                    <Stack layers={1} />
                </div>
                <h1>{heading}</h1>
                {welcome && <p className="first">{copy.first}</p>}
                <p>{welcome ? `${copy.none} ${copy.orient}` : copy.orient}</p>
                <Link href="/about" className="about-link" as="button">
                    <Icon name="info" />
                    {copy.about}
                </Link>
            </section>
        </Inside>
    );
}
