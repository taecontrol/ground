import { Head, usePage } from '@inertiajs/react';
import { Facts, Page, PageHeader } from '@/components/ui/Page';
import { accessNotice, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { hostOf } from '@/lib/address';
import type { SharedProps } from '@/types';

interface Props extends SharedProps {
    is_admin: boolean;
}

export default function About() {
    const { copy } = useLocale();
    const { community, app_url, is_admin: admin, search_provider } = usePage<Props>().props;

    return (
        <Inside admin={admin}>
            <Head title={`${copy.about} · Ground`} />
            <Page>
                <PageHeader title={copy.about} backLabel={community ?? ''} />
                <Facts
                    facts={[
                        { icon: 'community', term: copy.name, detail: community },
                        { icon: 'globe', term: copy.address, detail: <code>{hostOf(app_url)}</code> },
                        {
                            icon: 'eye',
                            term: copy.access,
                            detail: accessNotice(copy, search_provider),
                        },
                    ]}
                />
            </Page>
        </Inside>
    );
}
