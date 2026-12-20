import { useState } from 'react';
import { AgentBadge } from '@/components/notes/Attribution';
import { MemberAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogEffect, Choices } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { TextField } from '@/components/ui/TextField';
import { fill, useLocale } from '@/i18n/locale';
import { reread, type Problem } from '@/lib/api';
import { day } from '@/lib/dates';
import type { ListedPerson, ListedAgent, Listing, NewLink, PendingLink } from '@/types';
import { ActionRow } from '@/components/ui/Row';
import { MemberWebhook } from '@/components/MemberWebhook';
import { AgentInstructions } from './AgentInstructions';
import { CreateLink, InviteDialog } from './Invite';

export type Member =
    | (ListedPerson & { agent: false; owner?: never; paused?: never; blocked?: never })
    | (ListedAgent & { agent: true; owner: string; email?: never; is_admin?: never; is_you?: never });
export type Action =
    | { kind: 'create' | 'tools' | 'invite' | 'instructions' }
    | { kind: 'link'; link: NewLink }
    | { kind: 'revoke'; link: PendingLink }
    | { kind: 'rename'; member: Member; draft?: string }
    | { kind: 'remove'; member: Member };

interface Controls {
    listing: Listing;
    community: string;
    open: (action: Action | null) => void;
    mutate: (
        method: 'post' | 'put' | 'delete',
        url: string,
        data?: { name: string } | { access: string },
    ) => Promise<void>;
}

interface ProfileProps extends Controls {
    member: Member;
    members: Member[];
    viewer: number;
    select: (member: Member) => void;
}

export function Profile({ member: m, members, listing, community, viewer, select, open, mutate }: ProfileProps) {
    const { copy, locale } = useLocale();
    const own = m.agent && m.owner_id === viewer;
    const agents = members.filter((a) => a.agent && a.owner_id === m.id);
    const admin = listing.is_admin;
    const path = '/agents/' + m.id;
    const spaces = m.agent ? listing.spaces.filter((s) => s.on_list || m.grants?.some((g) => g.space_id === s.id)) : [];
    return (
        <div className="text-left text-[15px] leading-snug font-normal text-ink">
            <div className="flex items-center gap-3.5 pr-8">
                <MemberAvatar member={m} size={52} />
                <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-2">
                        <strong className="text-[22px] font-bold tracking-[-0.025em] wrap-anywhere">{m.name}</strong>
                        {m.agent && <AgentBadge writer={{ kind: 'agent' }} />}
                    </h2>
                    <p className="mt-0.5 text-[14px] wrap-anywhere">
                        {m.agent
                            ? fill(copy.ownedBy, { name: m.owner })
                            : [m.is_you && copy.you, m.is_admin ? copy.role : copy.personRole, m.email]
                                  .filter(Boolean)
                                  .join(' · ')}
                    </p>
                </div>
            </div>
            {m.agent && (m.paused || m.blocked) && (
                <div role="status" className="mt-5 rounded-button bg-tint px-3.5 py-3 text-[14px] wrap-anywhere">
                    {m.paused && (
                        <p className="flex items-center gap-2">
                            <Icon name="clock" className="size-4" />
                            {own ? copy.youPaused : fill(copy.ownerPaused, { name: m.owner })}
                        </p>
                    )}
                    {m.blocked && (
                        <p className="mt-1 flex items-center gap-2 first:mt-0">
                            <Icon name="lock" className="size-4" />
                            {copy.adminBlocked}
                        </p>
                    )}
                </div>
            )}
            {own && (
                <ActionRow
                    icon="guide"
                    title={copy.sessionInstructions}
                    opensDialog
                    onClick={() => open({ kind: 'instructions' })}
                >
                    Codex · Claude Code
                </ActionRow>
            )}
            {own && <MemberWebhook member={m.id} agent={m} hook={m.webhook} />}
            {m.agent && !!m.connections?.length && (
                <div className="mt-6">
                    <h3 className="mb-2 font-semibold">{copy.connections}</h3>
                    {m.connections.map((c) => (
                        <div
                            className="flex flex-wrap items-center justify-between gap-2 border-t border-rule py-2"
                            key={c.id}
                        >
                            <div className="min-w-0 flex-1 basis-40 wrap-anywhere">
                                <bdi>{c.name}</bdi> · {c.destination}
                                <p className="text-[14px] text-sub">{c.callback}</p>
                                <p className="text-[14px] text-sub">
                                    {day(c.created_at, locale)} ·{' '}
                                    {c.expires_at
                                        ? fill(copy.expires, { date: day(c.expires_at, locale) })
                                        : copy.noExpiry}
                                </p>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-red hover:bg-blush"
                                aria-label={fill(copy.revokeNamed, { name: c.name, destination: c.destination })}
                                pendingAnnouncement={copy.revokeConnection}
                                onClick={() => mutate('delete', '/credentials/' + c.id)}
                            >
                                {copy.revokeConnection}
                            </Button>
                        </div>
                    ))}
                </div>
            )}
            {own && (
                <div className="mt-6">
                    <h3 className="mb-2 font-semibold">{copy.agentSpaceAccess}</h3>
                    {!spaces.length && <p>{copy.noAgentSpaces}</p>}
                    {spaces.map((s) => {
                        const level = m.grants?.find((g) => g.space_id === s.id)?.access ?? 'none';
                        const url = '/spaces/' + s.id + path;
                        return (
                            <label
                                key={s.id}
                                className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-t border-rule py-2"
                            >
                                <span className="flex min-w-0 flex-1 basis-32 items-center gap-2">
                                    <Icon
                                        name={s.visibility === 'open' ? 'globe' : 'lock'}
                                        className="size-4 shrink-0 text-sub"
                                    />
                                    <span className="wrap-anywhere">
                                        {s.name}
                                        {s.purpose && <span className="block text-[14px] text-sub">{s.purpose}</span>}
                                    </span>
                                </span>
                                <span className="relative">
                                    <AccessSelect
                                        label={[s.name, s.purpose].filter(Boolean).join(' · ')}
                                        level={level}
                                        onList={s.on_list}
                                        url={url}
                                        mutate={mutate}
                                    />
                                    <Icon
                                        name="expand"
                                        className="pointer-events-none absolute top-3 right-2 size-4 text-sub"
                                    />
                                </span>
                            </label>
                        );
                    })}
                </div>
            )}
            {!m.agent && agents.length > 0 && (
                <div className="mt-6">
                    <h3 className="mb-2 font-semibold wrap-anywhere">{fill(copy.ownerAgents, { name: m.name })}</h3>
                    {agents.map((a) => (
                        <button
                            type="button"
                            key={a.id}
                            className="flex min-h-14 w-full items-center gap-2.5 border-t border-rule py-2 text-left hover:bg-tint"
                            onClick={() => select(a)}
                        >
                            <MemberAvatar member={a} size={30} />
                            <span className="min-w-0 wrap-anywhere">{a.name}</span>
                            <AgentBadge writer={{ kind: 'agent' }} />
                            <Icon name="next" className="ml-auto size-4" />
                        </button>
                    ))}
                </div>
            )}
            {m.agent && (own || admin) && (
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-rule pt-4">
                    {own && (
                        <>
                            <Button size="sm" variant="link" onClick={() => open({ kind: 'rename', member: m })}>
                                <Icon name="pencil" className="size-4" />
                                {copy.renameAgent}
                            </Button>
                            <Button
                                size="sm"
                                variant="link"
                                pendingAnnouncement={m.paused ? copy.resumeAgent : copy.pauseAgent}
                                onClick={() => mutate(m.paused ? 'delete' : 'put', path + '/pause')}
                            >
                                {m.paused ? copy.resumeAgent : copy.pauseAgent}
                            </Button>
                        </>
                    )}
                    {admin && (
                        <Button
                            size="sm"
                            variant="link"
                            pendingAnnouncement={m.blocked ? copy.unblockAgent : copy.blockAgent}
                            onClick={() => mutate(m.blocked ? 'delete' : 'put', path + '/block')}
                        >
                            {m.blocked ? copy.unblockAgent : copy.blockAgent}
                        </Button>
                    )}
                    <Button
                        size="sm"
                        variant="ghost"
                        className="text-red hover:bg-blush"
                        onClick={() => open({ kind: 'remove', member: m })}
                    >
                        {copy.deleteAgent}
                    </Button>
                </div>
            )}
            {admin && !m.agent && !(m.is_you && listing.only_admin) && (
                <div className="mt-5 flex flex-wrap gap-2 border-t border-rule pt-4">
                    <Button
                        size="sm"
                        variant="link"
                        onClick={() => mutate(m.is_admin ? 'delete' : 'post', '/people/' + m.id + '/admin')}
                    >
                        {m.is_you ? copy.resign : m.is_admin ? copy.demote : copy.promote}
                    </Button>
                    {!m.is_you && (
                        <Button
                            size="sm"
                            variant="ghost"
                            className="text-red hover:bg-blush"
                            onClick={() => open({ kind: 'remove', member: m })}
                        >
                            {fill(copy.removeFrom, { community })}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}

function AccessSelect({
    label,
    level,
    onList,
    url,
    mutate,
}: {
    label: string;
    level: string;
    onList: boolean;
    url: string;
    mutate: Controls['mutate'];
}) {
    const { copy } = useLocale();
    const [saving, setSaving] = useState(false);
    return (
        <select
            aria-label={label}
            aria-busy={saving}
            aria-disabled={saving}
            className="h-10 min-w-[120px] appearance-none rounded-small border border-edge bg-white pr-8 pl-3 text-[14px] font-medium hover:bg-tint aria-busy:opacity-60"
            value={level}
            onChange={async (e) => {
                if (saving) return;
                const access = e.target.value;
                setSaving(true);
                await (access === 'none' ? mutate('delete', url) : mutate('put', url, { access }));
                setSaving(false);
            }}
        >
            <option value="none">{copy.noAccess}</option>
            <option value="read">{copy.readSpace}</option>
            {onList && <option value="write">{copy.writeSpace}</option>}
        </select>
    );
}

interface DialogProps extends Controls {
    action: Action;
    busy: boolean;
    problem: Problem | 'linkLost' | null;
    report: (problem: Problem | 'linkLost' | null) => void;
}

export function MemberDialog({ action, listing, community, open, mutate, busy, problem, report }: DialogProps) {
    const { copy, locale } = useLocale();
    const [name, setName] = useState(action.kind === 'rename' ? (action.draft ?? action.member.name) : '');
    const [invalid, fail] = useState(false);
    const close = () => open(null);
    const dates = (link: PendingLink) =>
        [
            fill(copy.created, { date: day(link.created_at, locale) }),
            fill(copy.expires, { date: day(link.expires_at, locale) }),
        ].join(' · ');
    if (action.kind === 'instructions') return <AgentInstructions onClose={close} />;
    if (action.kind === 'create' || action.kind === 'rename') {
        const rename = action.kind === 'rename';
        function submit() {
            if (
                !name.trim() ||
                /^[\p{Z}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]*$|[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)
            ) {
                fail(true);
                return;
            }
            return action.kind === 'rename'
                ? mutate('put', '/agents/' + action.member.id, { name })
                : mutate('post', '/agents', { name });
        }
        return (
            <Dialog title={rename ? copy.renameAgent : copy.createAgent} align="start" onClose={close}>
                <TextField
                    name="agent-name"
                    label={copy.name}
                    className="mt-5"
                    autoComplete="off"
                    maxLength={120}
                    value={name}
                    error={invalid ? (name.trim() ? copy.agentNameInvalid : copy.keyNameRequired) : null}
                    onChange={(v) => {
                        setName(v);
                        report(null);
                        fail(false);
                    }}
                    onSubmit={submit}
                />
                {problem && (
                    <Message className="mt-4" problem>
                        {copy[problem]}
                    </Message>
                )}
                <Button
                    variant="primary"
                    focusableWhenDisabled
                    disabled={busy}
                    className="mt-5 ml-auto flex"
                    onClick={submit}
                >
                    {rename ? copy.save : copy.createMember}
                </Button>
            </Dialog>
        );
    }
    if (action.kind === 'remove') {
        const m = action.member;
        const agents = listing.agents.some((a) => a.owner_id === m.id);
        return (
            <Dialog
                title={
                    m.agent
                        ? fill(copy.deleteAgentTitle, { name: m.name })
                        : fill(copy.removeFrom, { community }) + ' · ' + m.name
                }
                onClose={close}
                described
                clearsClose
            >
                <DialogEffect>
                    {m.agent
                        ? fill(copy.deleteAgentEffect, { community })
                        : fill(copy.removeBody, { community }) + (agents ? ' ' + copy.removeAgentsEffect : '')}
                </DialogEffect>
                <Choices
                    label={m.agent ? copy.deleteAgent : copy.removeButton}
                    onCancel={close}
                    onConfirm={() => mutate('delete', (m.agent ? '/agents/' : '/people/') + m.id)}
                />
            </Dialog>
        );
    }
    if (!listing.is_admin) return null;
    if (action.kind === 'invite')
        return (
            <Dialog title={fill(copy.inviteTo, { community })} align="start" onClose={close}>
                <p className="mt-4">{copy.inviteInfo}</p>
                <CreateLink
                    className="mt-5 ml-auto flex"
                    onCreated={async (link) => {
                        open(link ? { kind: 'link', link } : null);
                        report(!(await reread()) ? 'unconfirmed' : link ? null : 'linkLost');
                    }}
                />
            </Dialog>
        );
    if (action.kind === 'link') return <InviteDialog link={action.link} onClose={close} />;
    if (action.kind === 'revoke')
        return (
            <Dialog title={copy.revokeTitle} icon="link" onClose={close}>
                <p className="mt-4">{fill(copy.linkBy, { name: action.link.created_by })}</p>
                <p className="text-[14px] text-sub">{dates(action.link)}</p>
                <Choices
                    label={copy.revoke}
                    onConfirm={() => mutate('delete', '/invites/' + action.link.id)}
                    onCancel={() => open({ kind: 'tools' })}
                />
            </Dialog>
        );
    return (
        <Dialog title={copy.memberTools} align="start" width="form" onClose={close}>
            <h3 className="mt-6 font-semibold">{copy.pending}</h3>
            {listing.links?.length ? (
                listing.links.map((link) => (
                    <div
                        className="mt-2 flex items-center justify-between gap-2 border-t border-rule py-2"
                        key={link.id}
                    >
                        <span className="wrap-anywhere">
                            {fill(copy.linkBy, { name: link.created_by })}
                            <span className="block text-[14px] text-sub">{dates(link)}</span>
                        </span>
                        <Button size="sm" onClick={() => open({ kind: 'revoke', link })}>
                            {copy.revoke}
                        </Button>
                    </div>
                ))
            ) : (
                <p className="mt-1">{copy.noLinks}</p>
            )}
            <h3 className="mt-6 font-semibold">{copy.former}</h3>
            {listing.former?.length ? (
                listing.former.map((p) => (
                    <div key={p.id} className="mt-2 border-t border-rule py-2 wrap-anywhere">
                        {p.name}
                        <p className="text-[14px] text-sub">
                            {p.removed_by ? fill(copy.removedBy, { name: p.removed_by }) : copy.left} ·{' '}
                            {day(p.ended_at, locale)}
                        </p>
                    </div>
                ))
            ) : (
                <p className="mt-1">{copy.noFormer}</p>
            )}
        </Dialog>
    );
}
