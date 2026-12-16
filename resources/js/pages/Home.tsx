import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { CreateLink, InviteDialog } from '@/components/people/Invite';
import { Button } from '@/components/ui/Button';
import { EmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { cn } from '@/lib/cn';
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
                <EmptyState title={heading} layers={first ? 1 : 3}>
                    {first && <p className={cn(emptyStateText, 'font-medium text-ink')}>{copy.first}</p>}
                    {first && !failed ? (
                        <CreateLink
                            className="mt-6"
                            onCreated={(created) => {
                                setLink(created);
                                setFailed(!created);
                            }}
                        />
                    ) : (
                        <Button href="/people" variant="primary" className="mt-6">
                            <Icon name="people" />
                            {copy.people}
                        </Button>
                    )}
                    {failed && (
                        <Message problem className="mt-4">
                            {copy.createFailed}
                        </Message>
                    )}
                    <AboutLink className="mt-2" />
                    {link && (
                        <InviteDialog
                            link={link}
                            onClose={() => {
                                setLink(null);
                                router.visit('/people');
                            }}
                        />
                    )}
                </EmptyState>
            ) : (
                <EmptyState title={heading} layers={1}>
                    <p className={emptyStateText}>{copy.orient}</p>
                    <AboutLink className="mt-4" />
                </EmptyState>
            )}
        </Inside>
    );
}

function AboutLink({ className }: { className: string }) {
    const { copy } = useLocale();

    return (
        <Button href="/about" variant="link" className={cn('mx-auto flex', className)}>
            <Icon name="info" />
            {copy.about}
        </Button>
    );
}
