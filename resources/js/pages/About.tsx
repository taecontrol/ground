import { Head, Link, usePage } from '@inertiajs/react';
import { Icon, type IconName } from '@/components/Icon';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { hostOf } from '@/lib/address';
import type { SharedProps } from '@/types';

interface Props extends SharedProps {
    is_admin: boolean;
}

export default function About() {
    const { copy } = useLocale();
    const { community, app_url, is_admin: admin } = usePage<Props>().props;
    const rows: { icon: IconName; term: string; detail: React.ReactNode }[] = [
        { icon: 'community', term: copy.name, detail: community },
        { icon: 'globe', term: copy.address, detail: <code>{hostOf(app_url)}</code> },
        { icon: 'eye', term: copy.access, detail: copy.operatorAccess },
    ];

    return (
        <Inside admin={admin}>
            <Head title={`${copy.about} · Ground`} />
            <section className="about">
                <div className="heading">
                    <Link href="/" as="button" aria-label={community ?? undefined}>
                        <Icon name="back" />
                    </Link>
                    <h1>{copy.about}</h1>
                </div>
                <dl>
                    {rows.map((row) => (
                        <div key={row.term}>
                            <Icon name={row.icon} />
                            <dt>{row.term}</dt>
                            <dd>{row.detail}</dd>
                        </div>
                    ))}
                </dl>
            </section>
        </Inside>
    );
}
