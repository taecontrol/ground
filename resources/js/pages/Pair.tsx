import { Head, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { Stack } from '@/components/Drawings';
import { Email } from '@/components/Email';
import { Icon } from '@/components/Icon';
import { Message } from '@/components/Message';
import { PrimaryButton } from '@/components/PrimaryButton';
import { fill, useLocale } from '@/i18n/locale';
import { Outside } from '@/layouts/Outside';
import { hostOf } from '@/lib/address';
import { send } from '@/lib/api';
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
                {message && (
                    <section className="failure">
                        <h1>{message}</h1>
                        {link === 'unconfirmed' && (
                            <a className="primary" href="/">
                                {copy.goHome}
                            </a>
                        )}
                    </section>
                )}
            </Outside>
        );
    }

    return (
        <Outside scene="return" ref={outside}>
            <Head title={`${name} · Ground`} />
            <section className="sign-in pairing">
                <div className="drawing">
                    <Stack />
                </div>
                <p className="invite-intro">{fill(copy.pairIntro, { name: link.passkey })}</p>
                <h1 className="whose">{link.name}</h1>
                <p className="whose-detail">
                    <Email address={link.email} />
                    <span>
                        <Icon name="community" />
                        {name}
                    </span>
                </p>
                <p className="domain">{hostOf(app_url)}</p>
                <PrimaryButton
                    label={copy.createKey}
                    icon="key"
                    describedBy={cancelled ? 'pair-error' : undefined}
                    onPress={create}
                />
                {cancelled && (
                    <Message problem id="pair-error">
                        {copy.cancelled}
                    </Message>
                )}
            </section>
        </Outside>
    );
}
