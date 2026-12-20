import { Head, usePage } from '@inertiajs/react';
import { WorkList } from '@/components/work/WorkList';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { SharedProps } from '@/types';

export default function Work() {
    const { copy } = useLocale();
    const { person, is_admin } = usePage<SharedProps & { is_admin: boolean }>().props;
    return (
        <Inside admin={is_admin} fills>
            <Head title={copy.work + ' · Ground'} />
            {person && <WorkList key={person.id} person={person.id} />}
        </Inside>
    );
}
