import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { CreateLink, InviteDialog } from '@/components/people/Invite';
import { Button } from '@/components/ui/Button';
import { EmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { openOver } from '@/lib/overlay';
import type { NewLink, SharedProps } from '@/types';

interface Props extends SharedProps {
    is_admin: boolean;
    alone: boolean;
    spaces_to_find: number;
}

export default function Home() {
    const { copy } = useLocale();
    const page = usePage<Props>();
    const { community, is_admin: admin, alone, spaces_to_find: toFind } = page.props;
    const [welcome] = useState(page.flash.welcome === true);
    const [link, setLink] = useState<NewLink | null>(null);
    const [failed, setFailed] = useState(false);
    const first = admin && alone;
    const found = toFind > 0;
    const heading = welcome ? fill(copy.welcome, { community: community ?? '' }) : found ? copy.findSpace : copy.empty;

    return (
        <Inside admin={admin}>
            <Head title={`${heading} · Ground`} />
            {welcome ? (
                <EmptyState title={heading} layers={first ? 1 : 3}>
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
                    <AboutLink className="mx-auto mt-2 flex" />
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
                <EmptyState title={heading} layers={found ? 3 : 1}>
                    {!found && <p className={emptyStateText}>{copy.orient}</p>}
                    <Button
                        variant="primary"
                        className="mt-6"
                        onClick={() => openOver(found ? '/spaces' : '/spaces/new')}
                    >
                        <Icon name={found ? 'find' : 'add'} />
                        {found ? copy.browseSpaces : copy.createSpace}
                    </Button>
                    <div className="mt-2 flex flex-wrap justify-center gap-1">
                        {first && (
                            <Button href="/people" variant="link" className="px-2.5">
                                <Icon name="people" />
                                {copy.people}
                            </Button>
                        )}
                        <AboutLink className="px-2.5" />
                    </div>
                </EmptyState>
            )}
        </Inside>
    );
}

function AboutLink({ className }: { className: string }) {
    const { copy } = useLocale();

    return (
        <Button href="/about" variant="link" className={className}>
            <Icon name="info" />
            {copy.about}
        </Button>
    );
}
