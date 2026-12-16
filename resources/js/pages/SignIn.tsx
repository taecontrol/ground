import { Head, usePage } from '@inertiajs/react';
import { useRef, useState } from 'react';
import { Entrance, EntranceName, entranceAction } from '@/components/outside/Entrance';
import { OutsideLink } from '@/components/outside/OutsideLink';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Domain } from '@/components/outside/Title';
import { Message } from '@/components/ui/Message';
import { useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { enterHome } from '@/lib/motion';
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
        await enterHome(outside.current);
    }

    return (
        <Outside scene="return" ref={outside}>
            <Head title={`${name} · Ground`} />
            <Entrance>
                <EntranceName>{name}</EntranceName>
                <Domain className="mt-4 mb-2.5 text-[19px] max-md:text-[16px]">{hostOf(app_url)}</Domain>
                <RaisedButton
                    label={copy.enter}
                    icon="key"
                    describedBy={failed ? 'sign-in-error' : undefined}
                    className={entranceAction}
                    onPress={signIn}
                />
                {failed && (
                    <Message problem id="sign-in-error" className={cn(entranceAction, 'mt-5')}>
                        {copy.failed}
                    </Message>
                )}
                {ended && !failed && <Message className={cn(entranceAction, 'mt-5')}>{copy.ended}</Message>}
                <OutsideLink href="/recover">{copy.lostKeys}</OutsideLink>
            </Entrance>
        </Outside>
    );
}
