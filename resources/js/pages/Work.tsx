import { Head, usePage } from '@inertiajs/react';
import { WorkList } from '@/components/work/WorkList';
import type { Work as WorkData } from '@/components/work/work';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { SharedProps } from '@/types';

export default function Work() {
    const { copy } = useLocale();
    const { person, is_admin, work } = usePage<SharedProps & { is_admin: boolean; work: WorkData }>().props;
    return (
        <Inside admin={is_admin} fills>
            <Head title={copy.work + ' · Ground'} />
            {person && <WorkList key={person.id} person={person.id} initial={work} />}
        </Inside>
    );
}
