import { Head } from '@inertiajs/react';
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
            <section className="waiting">
                <p className="domain">{error.status}</p>
                <h1>{message}</h1>
                <a className="primary" href="/">
                    {copy.goHome}
                </a>
            </section>
        </Outside>
    );
}
