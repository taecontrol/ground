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
}

export type SetupStatus = { state: 'waiting'; reference: string } | { state: 'approved'; reference: string };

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

export interface Listing {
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
