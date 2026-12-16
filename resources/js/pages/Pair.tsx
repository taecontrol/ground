import { Head, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Entrance, EntranceName, entranceAction } from '@/components/outside/Entrance';
import { RaisedButton } from '@/components/outside/RaisedButton';
import { Standstill } from '@/components/outside/Standstill';
import { Domain } from '@/components/outside/Title';
import { Email } from '@/components/ui/Email';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
import { cn } from '@/lib/cn';
import { enterHome } from '@/lib/motion';
import { createPasskey } from '@/lib/passkeys';
import type { PairingOwner, SharedProps } from '@/types';

type Link = 'checking' | 'gone' | 'unreachable' | 'unconfirmed' | PairingOwner;

const NOT_FOUND = 404;
const REFUSED = 422;

export default function Pair() {
    const { community, app_url } = usePage<SharedProps>().props;
    const { copy } = useLocale();
    const [link, setLink] = useState<Link>('checking');
    const [pairing] = useState(() => ({
        'X-Ground-Pairing': typeof window === 'undefined' ? '' : window.location.hash.slice(1),
    }));
    const [cancelled, setCancelled] = useState(false);
    const outside = useRef<HTMLDivElement>(null);
    const name = community ?? '';

    useEffect(() => {
        void send<PairingOwner>('get', '/pair/status', undefined, pairing).then((reply) =>
            setLink(reply.ok && reply.body ? reply.body : reply.status === NOT_FOUND ? 'gone' : 'unreachable'),
        );
    }, [pairing]);

    useEffect(() => {
        const reopen = () => window.location.reload();
        window.addEventListener('hashchange', reopen);
        return () => window.removeEventListener('hashchange', reopen);
    }, []);

    async function settleUnconfirmed() {
        const after = await send('get', '/pair/status', undefined, pairing);
        if (after.ok) {
            setCancelled(true);
        } else if (after.status === NOT_FOUND) {
            window.location.assign('/sign-in');
        } else {
            setLink('unconfirmed');
        }
    }

    async function create() {
        setCancelled(false);
        const options = await send<Parameters<typeof createPasskey>[0]>(
            'post',
            '/pair/passkey-options',
            undefined,
            pairing,
        );
        if (options.status === NOT_FOUND) {
            setLink('gone');
            return;
        }
        const credential = options.ok && options.body ? await createPasskey(options.body).catch(() => null) : null;
        if (!credential) {
            setCancelled(true);
            return;
        }
        const reply = await send('post', '/pair', credential, pairing);
        if (reply.ok) {
            await enterHome(outside.current);
        } else if (reply.status === NOT_FOUND) {
            setLink('gone');
        } else if (reply.status === REFUSED) {
            setCancelled(true);
        } else {
            await settleUnconfirmed();
        }
    }

    if (typeof link === 'string') {
        const message = {
            checking: null,
            gone: copy.invalidLink,
            unreachable: copy.failure,
            unconfirmed: copy.pairUnconfirmed,
        }[link];

        return (
            <Outside scene="steps" ref={outside}>
                <Head title={`${message ?? name} · Ground`} />
                {message && <Standstill title={message} leadsHome={link === 'unconfirmed'} />}
            </Outside>
        );
    }

    return (
        <Outside scene="return" ref={outside}>
            <Head title={`${name} · Ground`} />
            <Entrance>
                <p className="text-[clamp(19px,1.8vw,24px)] text-balance wrap-anywhere text-sky">
                    {fill(copy.pairIntro, { name: link.passkey })}
                </p>
                <EntranceName person>{link.name}</EntranceName>
                <p
                    className={cn(
                        'mt-3 flex flex-wrap justify-center gap-x-[18px] gap-y-1 text-[18px] text-sky',
                        'max-md:flex-col max-md:items-center max-md:text-[16px]',
                    )}
                >
                    <Email address={link.email} className={detail} />
                    <span className={detail}>
                        <Icon name="community" />
                        {name}
                    </span>
                </p>
                <Domain className="mt-1.5 mb-2.5 max-md:text-[16px]">{hostOf(app_url)}</Domain>
                <RaisedButton
                    label={copy.createKey}
                    icon="key"
                    describedBy={cancelled ? 'pair-error' : undefined}
                    className={entranceAction}
                    onPress={create}
                />
                {cancelled && (
                    <Message problem id="pair-error" className={cn(entranceAction, 'mt-5')}>
                        {copy.cancelled}
                    </Message>
                )}
            </Entrance>
        </Outside>
    );
}

const detail = 'inline-flex max-w-full items-center gap-[7px] wrap-anywhere';
