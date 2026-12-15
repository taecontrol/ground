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
