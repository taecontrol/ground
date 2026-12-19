import { Head } from '@inertiajs/react';
import { RaisedLink } from '@/components/outside/RaisedButton';
import { Domain, Title } from '@/components/outside/Title';
import { Page } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';

export default function AuthorizationError({ reason, redirect }: { reason: string; redirect: string }) {
    const { copy } = useLocale();

    return (
        <Outside scene="return">
            <Head title={copy.invalidAuthorization + ' · Ground'} />
            <Page className="max-w-[456px]">
                <Domain>{reason}</Domain>
                <Title>{copy.invalidAuthorization}</Title>
                <Domain className="mt-6">{new URL(redirect).origin}</Domain>
                <RaisedLink href={redirect} label={copy.returnError} />
            </Page>
        </Outside>
    );
}
