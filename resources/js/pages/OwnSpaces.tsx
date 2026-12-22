import { Head, usePage } from '@inertiajs/react';
import { OwnSpaces as List } from '@/components/spaces/OwnSpaces';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { SharedProps } from '@/types';

export default function OwnSpaces() {
    const { copy } = useLocale();
    const { is_admin: admin } = usePage<SharedProps & { is_admin: boolean }>().props;

    return (
        <Inside admin={admin} fills>
            <Head title={`${copy.spaces} · Ground`} />
            <List />
        </Inside>
    );
}
