import { Head, usePage } from '@inertiajs/react';
import { Facts, Page, PageHeader } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { hostOf } from '@/lib/address';
import type { SharedProps } from '@/types';

interface Props extends SharedProps {
    is_admin: boolean;
    search_provider: 'openrouter' | 'local' | null;
}

export default function About() {
    const { copy } = useLocale();
    const { community, app_url, is_admin: admin, search_provider } = usePage<Props>().props;

    const search = search_provider === 'openrouter' ? copy.openRouterSearch : copy.localSearch;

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
                            detail: search_provider ? [copy.operatorAccess, search].join(' ') : copy.operatorAccess,
                        },
                    ]}
                />
            </Page>
        </Inside>
    );
}
