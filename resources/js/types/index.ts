export type Locale = 'en' | 'es';

export interface SignedInPerson {
    id: number;
    name: string;
    email: string;
}

export interface SharedProps {
    [key: string]: unknown;
    locale: Locale;
    community: string | null;
    person: SignedInPerson | null;
    app_url: string;
    search_provider?: 'openrouter' | 'local' | null;
    spaces?: ListedSpace[] | null;
    waiting?: number | null;
    provisional?: true;
}

export interface OpeningNote {
    number: number;
    title?: string;
}

export type Visibility = 'open' | 'members_only';

export interface ListedSpace {
    id: string;
    name: string;
    purpose: string | null;
    visibility: Visibility;
}

export interface FoundSpace extends ListedSpace {
    people: number;
    on_list: boolean;
}

export interface Browsing {
    is_admin: boolean;
    spaces: FoundSpace[];
    has_deleted: boolean;
    unseen: { members_only: number; unattended: number } | null;
}

export interface TrashedSpace extends ListedSpace {
    deleted_at: string;
    deleted_by: string | null;
}

export interface UnattendedSpace extends ListedSpace {
    since: string | null;
}

export interface Unclaimed {
    members_only: number;
    spaces: UnattendedSpace[];
}

export interface SpacePerson {
    id: number;
    name: string;
    is_you: boolean;
}

export type SpaceCandidate = (SpacePerson & { kind: 'person' }) | (Agent & { kind: 'agent' });

export type SpaceEventKind =
    | 'created'
    | 'renamed'
    | 'purpose_changed'
    | 'opened'
    | 'closed'
    | 'joined'
    | 'added'
    | 'removed'
    | 'left'
    | 'claimed'
    | 'deleted'
    | 'restored'
    | 'agent_access'
    | 'agent_departed'
    | 'departed'
    | 'guide_set'
    | 'guide_cleared'
    | 'note_trashed'
    | 'note_restored'
    | 'note_purged'
    | 'columns_reordered'
    | 'state_added'
    | 'state_edited'
    | 'state_deleted';

export type HistoryLine = (
    | { kind: 'columns_reordered'; from: number[]; to: number[] }
    | { kind: 'state_added'; from: null; to: CardState }
    | { kind: 'state_deleted'; from: CardState; to: CardState | null }
    | { kind: 'state_edited'; from: CardState; to: CardState }
    | {
          kind: Exclude<SpaceEventKind, 'columns_reordered' | 'state_added' | 'state_edited' | 'state_deleted'>;
          from: string | null;
          to: string | null;
      }
) & {
    actor: string | null;
    actor_kind: NoteMover['kind'] | null;
    subject: string | null;
    at: string;
};

export type SpacePanel =
    | 'people'
    | 'adding'
    | 'history'
    | 'settings'
    | 'opening'
    | 'closing'
    | 'deleting'
    | 'leaving'
    | 'trash';

export interface CardCounts {
    active: number;
    trash: number;
}

export type SpaceTab = 'notes' | 'board' | 'list';

export interface ShownSpace extends ListedSpace {
    initial_view: SpaceTab;
    state_counts?: Record<number, CardCounts>;
    assignees: Assignee[];
    states: CardState[];
    is_admin: boolean;
    on_list: boolean;
    can_keep: boolean;
    people: SpacePerson[];
    agents: SpaceAgent[];
    candidates: SpaceCandidate[] | null;
    history: HistoryLine[] | null;
    trash_count: number | null;
    trash: TrashedNote[] | null;
}

export interface NoteMover {
    name: string;
    kind: NoteWriter['kind'];
}

export interface TrashedNote {
    number: number;
    title: string;
    by: NoteMover;
    at: string;
}

export interface SetupStatus {
    state: 'waiting' | 'approved';
    reference: string;
    expires_at: string;
}

export type RecoveryStatus =
    | { state: 'waiting'; reference: string }
    | { state: 'approved'; reference: string; name: string; email: string };

export interface ListedPerson {
    id: number;
    name: string;
    is_admin: boolean;
    is_you: boolean;
    email: string | null;
}

export interface PendingLink {
    id: number;
    created_by: string;
    created_at: string;
    expires_at: string;
}

export interface FormerMember {
    id: number;
    name: string;
    ended_at: string;
    removed_by: string | null;
}

export type Grant = 'read' | 'write';
export interface Agent {
    id: number;
    name: string;
    blocked: boolean;
    paused: boolean;
}
export interface SpaceAgent extends Agent {
    owner: string;
    access: Grant;
}
export interface Webhook {
    id: string;
    domain: string;
}
export interface ListedAgent extends Agent {
    webhook: Webhook | null;
    owner_id: number;
    connections:
        | {
              id: number;
              name: string;
              callback: string;
              destination: string;
              created_at: string;
              expires_at: string | null;
          }[]
        | null;
    grants: { space_id: string; access: Grant }[] | null;
}
export interface Listing {
    agents: ListedAgent[];
    spaces: (ListedSpace & { on_list: boolean })[];
    is_admin: boolean;
    only_admin: boolean;
    alone: boolean;
    people: ListedPerson[];
    links: PendingLink[] | null;
    former: FormerMember[] | null;
}

export interface Standing {
    is_admin: boolean;
    only_admin: boolean;
    alone: boolean;
}

export interface NewLink {
    url: string;
    expires_at: string;
}

export interface ListedPasskey {
    id: number;
    name: string | null;
    created_at: string;
    last_used_at: string | null;
}

export interface PendingPairing {
    id: number;
    name: string;
    expires_at: string;
}

export interface Keyring {
    passkeys: ListedPasskey[];
    link: PendingPairing | null;
}

export interface NewPairingLink {
    id: number;
    url: string;
    expires_at: string;
}

export interface PairingOwner {
    passkey: string;
    name: string;
    email: string;
}

export type SecurityEventKind =
    | 'account_created'
    | 'account_recovered'
    | 'signed_in'
    | 'signed_out'
    | 'identity_confirmed'
    | 'admin_granted'
    | 'admin_revoked'
    | 'passkey_added'
    | 'passkey_renamed'
    | 'passkey_removed'
    | 'pairing_link_created'
    | 'pairing_link_cancelled'
    | 'notifications_on'
    | 'notifications_off';

export interface ListedSecurityEvent {
    id: number;
    kind: SecurityEventKind;
    actor: 'person' | 'console';
    actor_name: string | null;
    subject: string | null;
    created_at: string;
}

export interface NoteWriter {
    name: string;
    kind: 'person' | 'agent';
    client: string;
}

export interface NoteRow {
    position?: number | null;
    movement?: string | null;
    assignee_has_access: boolean;
    card: Card;
    number: number;
    title: string;
    tags: string[];
    by: NoteWriter;
    at: string;
    fresh: boolean;
    guide: boolean;
    files: number;
}

export interface RemovedFile {
    id: string;
    revision: number;
    name: string;
    size: number;
    by: NoteWriter;
    at: string;
}

export interface NoteFile {
    revision: number;
    id: string;
    name: string;
    size: number;
    by: NoteWriter;
    at: string;
    opens: boolean;
    picture: boolean;
}

export interface CardState {
    id: number;
    en: string;
    es: string;
    category: 'pending' | 'in_progress' | 'finished';
}

export type Assignee = { id: number; name: string; kind: NoteWriter['kind'] };
export type CardValues = { state: number; assignee: Assignee; due: string | null; external_reference: string | null };
export type Card = { version: number; value: CardValues | null };
export type CardRevision = Card & { by: NoteWriter; at: string };

export interface InboxRow {
    until: string | null;
    number: number;
    space: string;
    title: string;
    due: string | null;
    revision: number;
    start_revision: number | null;
    assigned: boolean;
    explicit: boolean;
    sender: Assignee;
    message: string | null;
    proposal: string | null;
    conversation_url: string | null;
}

export interface PersonalRequest {
    request: InboxRow | null;
    person: number;
    today: string;
    active: boolean;
    revision: number;
    until: string | null;
}

export interface ShownNote {
    inbox: PersonalRequest | null;
    card: Card;
    states: CardState[];
    assignees: Assignee[];
    assignee_has_access: boolean;
    number: number;
    space: string;
    title: string;
    body: string;
    tags: string[];
    text_version: number;
    origin: NoteWriter;
    created_at: string;
    by: NoteWriter;
    at: string;
    can_write: boolean;
    trashed: { by: NoteMover; at: string } | null;
    citations: NoteCitation[];
    cited_by: CitableNote[];
    files: NoteFile[];
    removed_files: RemovedFile[];
}

export interface NoteCitation {
    number: number;
    title: string | null;
}

export interface CitableNote {
    number: number;
    title: string;
    space: string;
    space_name: string;
}

export interface SavedNote {
    number: number;
    text_version: number;
    title: string;
    body: string;
    tags: string[];
    by: NoteWriter;
    at: string;
    new_version: boolean;
    superseded: boolean;
    also_changed_by: NoteWriter[];
    citations: NoteCitation[];
}
