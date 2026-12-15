export type Locale = 'en' | 'es';

export interface SignedInPerson {
    name: string;
    email: string;
    is_admin: boolean;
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
