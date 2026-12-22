import { usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { InstallSteps } from '@/components/InstallSteps';
import { Button } from '@/components/ui/Button';
import { Message } from '@/components/ui/Message';
import { Section } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { change, type Problem } from '@/lib/api';
import { useInstallOffer } from '@/lib/install';
import { ADDRESS, reachOf, subscribe, unsubscribe, type Reach } from '@/lib/notifications';

const RELOAD = ['notifications', 'history'];

export interface NotificationStanding {
    key: string;
    on: boolean;
}

export function Notifications() {
    const { copy } = useLocale();
    const { version, props } = usePage<{ notifications: NotificationStanding }>();
    const { key, on: registered } = props.notifications;
    const phone = useInstallOffer() === 'phone';
    const [reach, setReach] = useState<Reach | null>(null);
    const [busy, setBusy] = useState(false);
    const [steps, setSteps] = useState(false);
    const [problem, report] = useState<{ wanted: boolean; what: Problem } | null>(null);
    const on = registered && reach === 'subscribed';

    useEffect(() => {
        let current = true;
        const look = () =>
            void reachOf().then(
                (found) => current && setReach(found),
                () => current && setReach('subscribed'),
            );
        look();
        document.addEventListener('visibilitychange', look);
        return () => {
            current = false;
            document.removeEventListener('visibilitychange', look);
        };
    }, []);

    async function turn(wanted: boolean) {
        setBusy(true);
        report(null);
        try {
            const device = wanted ? await subscribe(key, version) : undefined;
            if (device !== null) {
                const reply = await change(wanted ? 'put' : 'delete', ADDRESS, device, RELOAD);
                if (reply.problem) report({ wanted, what: reply.problem });
                else if (!wanted) void unsubscribe().catch(() => {});
            }
        } catch {
            report({ wanted, what: 'actionFailed' });
        }
        setReach(await reachOf().catch(() => 'subscribed' as const));
        setBusy(false);
    }

    if (reach === null) return null;

    const shown = on ? 'on' : reach === 'unsupported' && phone ? 'install' : reach;
    const text = {
        on: copy.notificationsOn,
        ready: copy.notificationsOff,
        subscribed: copy.notificationsOff,
        blocked: copy.notificationsBlocked,
        install: copy.notificationsInstall,
        unsupported: copy.notificationsUnsupported,
    }[shown];

    return (
        <Section id="notifications-title" icon="bell" title={copy.notifications} className="pb-5">
            <div className="mt-1.5 ml-8 flex items-center gap-[18px] max-xs:flex-col max-xs:items-stretch max-xs:gap-3">
                <p className="min-w-0 flex-1 text-[15px] leading-[1.45] text-pretty text-sub" aria-live="polite">
                    {text}
                </p>
                {(shown === 'ready' || shown === 'subscribed') && (
                    <Button variant="primary" disabled={busy} onClick={() => turn(true)}>
                        {copy.turnOn}
                    </Button>
                )}
                {shown === 'on' && (
                    <Button variant="outline" disabled={busy} onClick={() => turn(false)}>
                        {copy.turnOff}
                    </Button>
                )}
                {shown === 'install' && (
                    <Button variant="outline" onClick={() => setSteps(true)}>
                        {copy.install}
                    </Button>
                )}
            </div>
            {problem && problem.wanted !== on && (
                <Message problem className="mt-4 ml-8">
                    {problem.what === 'unconfirmed' ? copy.unconfirmed : copy.failure}
                </Message>
            )}
            {steps && <InstallSteps on="phone" onClose={() => setSteps(false)} />}
        </Section>
    );
}
