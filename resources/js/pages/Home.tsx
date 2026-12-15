import { Head, Link, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Stack } from '@/components/Drawings';
import { Icon } from '@/components/Icon';
import { CreateLink, InviteDialog } from '@/components/Invite';
import { Message } from '@/components/Message';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { NewLink, SharedProps } from '@/types';

interface Props extends SharedProps {
    is_admin: boolean;
    alone: boolean;
}

export default function Home() {
    const { copy } = useLocale();
    const page = usePage<Props>();
    const { community, is_admin: admin, alone } = page.props;
    const [welcome] = useState(page.flash.welcome === true);
    const [link, setLink] = useState<NewLink | null>(null);
    const [failed, setFailed] = useState(false);
    const first = admin && alone;
    const heading = welcome ? fill(copy.welcome, { community: community ?? '' }) : copy.empty;

    return (
        <Inside admin={admin}>
            <Head title={`${heading} · Ground`} />
            {welcome ? (
                <section className="empty people-home">
                    <div className="drawing">
                        <Stack layers={first ? 1 : 3} />
                    </div>
                    <h1>{heading}</h1>
                    {first && <p className="first">{copy.first}</p>}
                    {first && !failed ? (
                        <CreateLink
                            onCreated={(created) => {
                                setLink(created);
                                setFailed(!created);
                            }}
                        />
                    ) : (
                        <Link href="/people" className="action blue" as="button">
                            <Icon name="people" />
                            {copy.people}
                        </Link>
                    )}
                    {failed && <Message problem>{copy.createFailed}</Message>}
                    <Link href="/about" className="about-link" as="button">
                        <Icon name="info" />
                        {copy.about}
                    </Link>
                    {link && (
                        <InviteDialog
                            link={link}
                            onClose={() => {
                                setLink(null);
                                router.visit('/people');
                            }}
                        />
                    )}
                </section>
            ) : (
                <section className="empty">
                    <div className="drawing">
                        <Stack layers={1} />
                    </div>
                    <h1>{heading}</h1>
                    <p>{copy.orient}</p>
                    <Link href="/about" className="about-link" as="button">
                        <Icon name="info" />
                        {copy.about}
                    </Link>
                </section>
            )}
        </Inside>
    );
}
