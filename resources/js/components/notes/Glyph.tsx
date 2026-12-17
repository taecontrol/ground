const paths = {
    heading: <path d="M6 5v14M18 5v14M6 12h12" />,
    subheading: <path d="M8 8v10M16 8v10M8 13h8" />,
    text: <path d="M5 6h14M12 6v13" />,
    bullets: (
        <>
            <path d="M10 7h10M10 12h10M10 17h10" />
            <circle cx="5" cy="7" r="1.1" fill="currentColor" />
            <circle cx="5" cy="12" r="1.1" fill="currentColor" />
            <circle cx="5" cy="17" r="1.1" fill="currentColor" />
        </>
    ),
    numbers: <path d="M10 7h10M10 12h10M10 17h10M4 5.5 5.5 4.6V9M4 14.6a1.3 1.3 0 0 1 2.4.6c0 1-2.4 1.7-2.4 3.3h2.6" />,
    checklist: (
        <>
            <rect x="3" y="4" width="6" height="6" rx="1.5" />
            <path d="m4.6 7 1.2 1.2L7.6 6" />
            <rect x="3" y="14" width="6" height="6" rx="1.5" />
            <path d="M12 7h9M12 17h9" />
        </>
    ),
    table: (
        <>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M3 9.5h18M3 14.8h18M10 4v16" />
        </>
    ),
    row: <path d="M3 5h18M3 11h18M12 15v6M9 18h6" />,
    column: <path d="M5 3v18M11 3v18M15 12h6M18 9v6" />,
};

export type GlyphName = keyof typeof paths;

export function Glyph({ name, className }: { name: GlyphName; className?: string }) {
    return (
        <svg
            className={className}
            width="19"
            height="19"
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {paths[name]}
        </svg>
    );
}
