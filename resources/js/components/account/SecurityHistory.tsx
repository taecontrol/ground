import { Dotted } from '@/components/ui/Dotted';
import { Icon } from '@/components/ui/Icon';
import { Section } from '@/components/ui/Page';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { clock } from '@/lib/dates';
import type { ListedSecurityEvent, SecurityEventKind } from '@/types';

export function SecurityHistory({ events }: { events: ListedSecurityEvent[] }) {
    const { copy, locale } = useLocale();

    if (events.length === 0) {
        return null;
    }

    const dates = new Intl.DateTimeFormat(locale === 'es' ? 'es' : 'en-GB', { dateStyle: 'long' });
    const days = Map.groupBy(events, (event) => dates.format(new Date(event.created_at)));

    return (
        <Section id="security-history-title" icon="shield" title={copy.securityHistory} className="mt-[22px]">
            {Array.from(days, ([date, entries]) => (
                <section key={date} className="mt-5 md:ml-8">
                    <h3 className="mb-1.5 flex items-center gap-3 text-[14px] font-medium text-sub after:h-px after:flex-1 after:bg-rule">
                        {date}
                    </h3>
                    <ol>
                        {entries.map((event) => (
                            <HistoryEntry key={event.id} event={event} />
                        ))}
                    </ol>
                </section>
            ))}
        </Section>
    );
}

function HistoryEntry({ event }: { event: ListedSecurityEvent }) {
    const { copy } = useLocale();
    const recovery = event.kind === 'account_recovered';
    const details: string[] = [];
    if (event.subject) {
        details.push(event.subject);
    }
    if (event.actor === 'console') {
        details.push(event.kind === 'account_created' || recovery ? copy.approvedByConsole : copy.throughConsole);
    } else if (event.actor_name) {
        details.push(fill(copy.eventBy, { name: event.actor_name }));
    }
    return (
        <li
            className={cn(
                'grid grid-cols-[52px_minmax(0,1fr)] items-baseline gap-3 py-2.5 text-left text-[15.5px] leading-[1.35] max-xs:gap-1.5',
                recovery && '-mx-3 rounded-field bg-tint px-3',
            )}
        >
            <time className="font-mono text-[14px] text-sub" dateTime={event.created_at}>
                {clock(event.created_at)}
            </time>
            <div className="wrap-anywhere">
                <strong className={cn('font-semibold tracking-[-0.01em]', recovery && 'font-bold text-blue')}>
                    {titleOf(event.kind, copy)}
                    {recovery && <Icon name="shield" className="ml-1.5 inline size-[17px] align-[-3px]" />}
                </strong>
                {details.length > 0 && (
                    <Dotted as="p" items={details} className="mt-px text-[14px] leading-[1.45] text-sub" />
                )}
            </div>
        </li>
    );
}

function titleOf(kind: SecurityEventKind, copy: ReturnType<typeof useLocale>['copy']): string {
    return {
        account_created: copy.eventAccountCreated,
        account_recovered: copy.eventAccountRecovered,
        signed_in: copy.eventSignedIn,
        signed_out: copy.eventSignedOut,
        identity_confirmed: copy.eventIdentityConfirmed,
        admin_granted: copy.eventAdminGranted,
        admin_revoked: copy.eventAdminRevoked,
        passkey_added: copy.eventPasskeyAdded,
        passkey_renamed: copy.eventPasskeyRenamed,
        passkey_removed: copy.eventPasskeyRemoved,
        pairing_link_created: copy.eventPairingLinkCreated,
        pairing_link_cancelled: copy.eventPairingLinkCancelled,
        notifications_on: copy.eventNotificationsOn,
        notifications_off: copy.eventNotificationsOff,
    }[kind];
}
