import { Head } from '@inertiajs/react';
import { Standstill } from '@/components/outside/Standstill';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

export default function Error({ error }: Props) {
    const { copy } = useLocale();
    const message = error.status === 404 ? copy.notFound : copy.failure;

    return (
        <Outside scene="return">
            <Head title={`${message} · Ground`} />
            <Standstill code={error.status} title={message} leadsHome />
        </Outside>
    );
}
