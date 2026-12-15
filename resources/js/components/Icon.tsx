const paths = {
    globe: (
        <>
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18" />
        </>
    ),
    user: (
        <>
            <circle cx="12" cy="8" r="3.5" />
            <path d="M5 20v-1.5a7.3 5 0 0 1 14 0V20" />
        </>
    ),
    arrows: <path d="m8 9 4-4 4 4m0 6-4 4-4-4" />,
    back: <path d="M20 12H4m7-7-7 7 7 7" />,
    info: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M11 11h1v5h1M12 8h.01" />
        </>
    ),
    exit: <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m-1-8h12m-5-5 5 5-5 5" />,
    check: <path d="m4 12 5 5L20 6" />,
    approved: (
        <>
            <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
            <path d="m8 12 2.7 2.7L16 9" stroke="#2146ed" />
        </>
    ),
    copy: (
        <>
            <rect x="8" y="8" width="12" height="13" rx="2" />
            <path d="M15.5 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2" />
        </>
    ),
    key: (
        <>
            <circle cx="8" cy="8" r="3.5" />
            <path d="M2.5 19v-1c0-5.5 11-5.5 11 0v1M18.5 12v8m0-3H21m-2.5-2h2" />
            <circle cx="18.5" cy="9.5" r="2.5" />
        </>
    ),
    error: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v6m0 3v.2" />
        </>
    ),
    spin: <path d="M12 3a9 9 0 1 0 9 9" />,
    community: (
        <path d="M3 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16m0-13h4a2 2 0 0 1 2 2v11M2 21h20M7 7h.5m3 0h.5m-4 4h.5m3 0h.5M8 21v-5h2v5" />
    ),
    eye: (
        <>
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
        </>
    ),
    device: (
        <>
            <rect x="5" y="2" width="14" height="20" rx="3" />
            <path d="M11 18h2" />
        </>
    ),
};

export type IconName = keyof typeof paths;

export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
    return (
        <svg
            className={`icon ${className}`.trim()}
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
