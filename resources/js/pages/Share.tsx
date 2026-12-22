import { Head, usePage } from '@inertiajs/react';
import { SaveShared } from '@/components/spaces/SaveShared';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import type { SharedProps } from '@/types';

export default function Share() {
    const { copy } = useLocale();
    const { is_admin: admin } = usePage<SharedProps & { is_admin: boolean }>().props;

    return (
        <Inside admin={admin} fills>
            <Head title={`${copy.shareTitle} · Ground`} />
            <SaveShared />
        </Inside>
    );
}
