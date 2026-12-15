import { Head, Link, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Email } from '@/components/Email';
import { Icon } from '@/components/Icon';
import { Message } from '@/components/Message';
import { Choices, Task } from '@/components/Task';
import { fill, useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { Outside } from '@/layouts/Outside';
import { reread, send } from '@/lib/api';
import type { SharedProps, Standing } from '@/types';

interface Props extends SharedProps {
    standing: Standing;
}

export default function Account() {
    const { copy } = useLocale();
    const { community, person, standing } = usePage<Props>().props;
    const [confirming, setConfirming] = useState(false);
    const [problem, setProblem] = useState<'failure' | 'unconfirmed' | null>(null);
    const [left, setLeft] = useState<string | null>(null);
    const name = community ?? '';

    async function leave() {
        const reply = await send('delete', `/account/${person?.id}`);
        if (reply.ok) {
            router.clearHistory();
            setLeft(name);
            return;
        }
        setConfirming(false);
        setProblem((await reread()) ? 'failure' : 'unconfirmed');
    }

    if (left !== null) {
        const departed = fill(copy.departed, { community: left });

        return (
            <Outside scene="steps">
                <Head title={`${departed} · Ground`} />
                <section className="failure">
                    <h1>{departed}</h1>
                </section>
            </Outside>
        );
    }

    return (
        <Inside admin={standing.is_admin}>
            <Head title={`${copy.account} · Ground`} />
            <section className="about">
                <div className="heading">
                    <Link href="/" as="button" aria-label={name}>
                        <Icon name="back" />
                    </Link>
                    <h1>{copy.account}</h1>
                </div>
                <dl>
                    <div>
                        <Icon name="user" />
                        <dt>{copy.name}</dt>
                        <dd>{person?.name}</dd>
                    </div>
                    <div>
                        <Icon name="mail" />
                        <dt>{copy.email}</dt>
                        <dd>{person && <Email address={person.email} />}</dd>
                    </div>
                </dl>
                {!standing.alone && (
                    <div className="departure">
                        {standing.only_admin ? (
                            <p>
                                <Icon name="info" />
                                {copy.onlyAdmin}
                            </p>
                        ) : (
                            <button
                                type="button"
                                className="leave"
                                aria-haspopup="dialog"
                                onClick={() => setConfirming(true)}
                            >
                                <Icon name="exit" />
                                {fill(copy.leave, { community: name })}
                                <Icon name="next" />
                            </button>
                        )}
                    </div>
                )}
                {problem && <Message problem>{copy[problem]}</Message>}
                {confirming && (
                    <Task
                        kind="leave"
                        title={fill(copy.leaveTitle, { community: name })}
                        icon="exit"
                        described
                        onClose={() => setConfirming(false)}
                    >
                        <p id="effect">{fill(copy.leaveBody, { community: name })}</p>
                        <Choices
                            label={fill(copy.leave, { community: name })}
                            onConfirm={leave}
                            onCancel={() => setConfirming(false)}
                        />
                    </Task>
                )}
            </section>
        </Inside>
    );
}
