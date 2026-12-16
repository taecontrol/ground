import { Dotted } from '@/components/ui/Dotted';
import { Section } from '@/components/ui/Page';
import { fill, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { clock, day } from '@/lib/dates';
import type { ListedSecurityEvent, SecurityEventKind } from '@/types';

export function SecurityHistory({ events }: { events: ListedSecurityEvent[] }) {
    const { copy, locale } = useLocale();

    if (events.length === 0) {
        return null;
    }

    return (
        <Section id="security-history-title" icon="shield" title={copy.securityHistory} className="mt-[22px]">
            <ul className="mt-1.5 ml-8">
                {events.map((event) => {
                    const details: string[] = [];
                    if (event.subject) {
                        details.push(event.subject);
                    }
                    if (event.actor === 'console') {
                        details.push(
                            event.kind === 'account_created' || event.kind === 'account_recovered'
                                ? copy.approvedByConsole
                                : copy.throughConsole,
                        );
                    } else if (event.actor_name) {
                        details.push(fill(copy.eventBy, { name: event.actor_name }));
                    }
                    details.push(`${day(event.created_at, locale)}, ${clock(event.created_at)}`);

                    return (
                        <li
                            key={event.id}
                            className={cn(
                                'flex flex-col items-start gap-px py-3 max-md:py-2.5',
                                'border-[color-mix(in_srgb,var(--color-rule)_60%,white)] not-first:border-t',
                            )}
                        >
                            <strong className="text-[15.5px] leading-[1.35] font-semibold tracking-[-0.01em] wrap-anywhere">
                                {titleOf(event.kind, copy)}
                            </strong>
                            <Dotted
                                items={details}
                                stacksOnPhone
                                className="text-[14px] leading-[1.45] text-sub"
                                itemClassName="inline-block"
                            />
                        </li>
                    );
                })}
            </ul>
        </Section>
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
    }[kind];
}
