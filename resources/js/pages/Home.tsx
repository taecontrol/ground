import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Inbox } from '@/components/inbox/Inbox';
import type { Inbox as InboxData } from '@/components/inbox/useInbox';
import { CreateLink, InviteDialog } from '@/components/people/Invite';
import { Button } from '@/components/ui/Button';
import { EmptyState, emptyStateText } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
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
    const { community, is_admin: admin, alone, person } = page.props;
    const inbox = page.flash.inbox as InboxData | undefined;
    const [welcome] = useState(page.flash.welcome === true);
    const [link, setLink] = useState<NewLink | null>(null);
    const [failed, setFailed] = useState(false);
    const first = admin && alone;

    return (
        <Inside admin={admin} fills>
            <Head title={copy.inbox + ' · Ground'} />
            {person && (
                <Inbox key={person.id} person={person.id} initial={inbox} awaited={page.props.provisional}>
                    <div className="flex min-h-0 flex-1 justify-center overflow-auto px-5 pb-20">
                        <div className="my-auto">
                            <EmptyState
                                title={welcome ? fill(copy.welcome, { community: community ?? '' }) : copy.inboxEmpty}
                                layers={welcome ? 3 : 1}
                            >
                                {welcome && (
                                    <>
                                        <p className={emptyStateText}>{copy.inboxEmpty}</p>
                                        {first ? (
                                            !failed && (
                                                <CreateLink
                                                    className="mt-5"
                                                    onCreated={(created) => {
                                                        setLink(created);
                                                        setFailed(!created);
                                                    }}
                                                />
                                            )
                                        ) : (
                                            <Button variant="primary" href="/spaces" className="mt-5">
                                                <Icon name="find" />
                                                {copy.browseSpaces}
                                            </Button>
                                        )}
                                        {failed && (
                                            <Message problem className="mt-4">
                                                {copy.createFailed}
                                            </Message>
                                        )}
                                        <div className="mt-2 flex flex-wrap justify-center">
                                            <Button href="/people" variant="link">
                                                {copy.members}
                                            </Button>
                                            <Button href="/about" variant="link">
                                                {copy.about}
                                            </Button>
                                        </div>
                                    </>
                                )}
                            </EmptyState>
                        </div>
                    </div>
                </Inbox>
            )}
            {link && (
                <InviteDialog
                    link={link}
                    onClose={() => {
                        setLink(null);
                        router.visit('/people');
                    }}
                />
            )}
        </Inside>
    );
}
