import { Head, router, usePage } from '@inertiajs/react';
import { useRef, useState } from 'react';
import { Stack } from '@/components/Drawings';
import { Message } from '@/components/Message';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { announceArrival, leave } from '@/lib/motion';
import { getPasskey } from '@/lib/passkeys';
import type { SharedProps } from '@/types';

interface Props extends SharedProps {
    ended: boolean;
}

export default function SignIn() {
    const { copy } = useLocale();
    const { community, app_url, ended } = usePage<Props>().props;
    const [failed, setFailed] = useState(false);
    const outside = useRef<HTMLDivElement>(null);
    const name = community ?? '';

    async function signIn() {
        setFailed(false);
        const options = await send<Parameters<typeof getPasskey>[0]>('post', '/sign-in/options');
        const credential = options.body ? await getPasskey(options.body).catch(() => null) : null;
        const reply = credential ? await send('post', '/sign-in', credential) : null;

        if (!reply?.ok) {
            setFailed(true);
            return;
        }
        await leave(outside.current);
        announceArrival();
        router.visit('/', { replace: true });
    }

    return (
        <Outside scene="return" ref={outside}>
            <Head title={`${name} · Ground`} />
            <section className="sign-in">
                <div className="drawing">
                    <Stack />
                </div>
                <h1 className={name.length > 14 ? 'multi' : undefined}>{name}</h1>
                <p className="domain">{hostOf(app_url)}</p>
                <PrimaryButton
                    label={copy.enter}
                    icon="key"
                    describedBy={failed ? 'sign-in-error' : undefined}
                    onPress={signIn}
                />
                {failed && (
                    <Message problem id="sign-in-error">
                        {copy.failed}
                    </Message>
                )}
                {ended && !failed && <Message>{copy.ended}</Message>}
            </section>
        </Outside>
    );
}
