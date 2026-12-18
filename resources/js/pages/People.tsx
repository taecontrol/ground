import { Head, usePage } from '@inertiajs/react';
import { Directory } from '@/components/people/Directory';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { Listing, SharedProps } from '@/types';

export default function People() {
    const { listing, community, person } = usePage<SharedProps & { listing: Listing }>().props;
    const { copy } = useLocale();
    return (
        <Inside admin={listing.is_admin} fills>
            <Head title={copy.members + ' · Ground'} />
            <Directory listing={listing} community={community ?? ''} viewer={person!.id} />
        </Inside>
    );
}
