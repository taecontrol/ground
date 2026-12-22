const paths = {
    inbox: <path d="M3 14 6 5h12l3 9v5H3zM3 14h5l1.5 2h5l1.5-2h5" />,
    notes: (
        <>
            <rect x="5" y="3" width="14" height="18" rx="2" />
            <path d="M9 8h6m-6 4h6m-6 4h3" />
        </>
    ),
    board: (
        <>
            <rect x="3" y="4" width="7" height="16" rx="1.5" />
            <rect x="14" y="4" width="7" height="11" rx="1.5" />
        </>
    ),
    list: <path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5" />,

    bell: <path d="M6 9.5a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4s2-1.5 2-6.5M10 20a2.3 2.3 0 0 0 4 0" />,
    calendar: (
        <>
            <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
            <path d="M8 3.5v4m8-4v4m-12 3h16" />
        </>
    ),
    clock: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
        </>
    ),
    monitor: (
        <>
            <rect x="2.5" y="4" width="19" height="13" rx="2" />
            <path d="M12 17v3.5m-4 0h8" />
        </>
    ),
    sun: (
        <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </>
    ),
    moon: <path d="M21 13.2A9 9 0 0 1 10.8 3 9 9 0 1 0 21 13.2Z" />,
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
    pin: <path transform="rotate(36 12 12)" d="M6 3h12l-2 3v5l3 3v1H5v-1l3-3V6zM12 15v7" />,
    expand: <path d="m6 9 6 6 6-6" />,
    arrows: <path d="m8 9 4-4 4 4m0 6-4 4-4-4" />,
    grip: <path strokeLinecap="round" strokeWidth="3.2" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" />,
    back: <path d="M20 12H4m7-7-7 7 7 7" />,
    info: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M11 11h1v5h1M12 8h.01" />
        </>
    ),
    guide: <path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14" />,
    exit: <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m-1-8h12m-5-5 5 5-5 5" />,
    check: <path d="m4 12 5 5L20 6" />,
    share: <path d="M12 15V2m-5 5 5-5 5 5M6 10H4v11h16V10h-2" />,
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
    ban: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="m5.6 5.6 12.8 12.8" />
        </>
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
    people: (
        <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2 20v-1.5c0-6.6 14-6.6 14 0V20m0-15a3.5 3.5 0 0 1 0 6.5m2 3c2.5.7 4 2.1 4 4V20" />
        </>
    ),
    shield: <path d="M12 2 4 5.4v5.5c0 5 3.4 8.6 8 11 4.6-2.4 8-6 8-11V5.4L12 2Zm-3.5 9.6 2.4 2.5 4.8-5" />,
    add: <path d="M5 12h14M12 5v14" />,
    next: <path d="m9 6 6 6-6 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    link: (
        <path d="m10 13.8a5 5 0 0 0 7.1 0l3-3A5 5 0 1 0 13 3.7l-1.8 1.8m2.8 4.7a5 5 0 0 0-7.1 0l-3 3A5 5 0 1 0 11 20.3l1.8-1.8" />
    ),
    remove: (
        <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2 20v-1.5c0-6.6 14-6.6 14 0V20m0-10h6" />
        </>
    ),
    mail: (
        <>
            <rect x="2" y="4.5" width="20" height="15" rx="3" />
            <path d="m3 6 9 7 9-7" />
        </>
    ),
    pencil: <path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4Zm9.5-13.5 4 4" />,
    trash: <path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />,
    lock: (
        <>
            <rect x="5" y="10" width="14" height="11" rx="2.25" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
        </>
    ),
    more: (
        <g fill="currentColor" stroke="none">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
        </g>
    ),
    find: (
        <>
            <circle cx="10.5" cy="10.5" r="7" />
            <path d="m16 16 5 5" />
        </>
    ),
    history: <path d="M3 4v5h5M3.4 9a9 9 0 1 1 .7 8M12 7v5l3 2" />,
    undo: <path d="m9 4-6 6 6 6M4 10h9q8 0 8 9" />,
    settings: (
        <>
            <path d="M3 7h8m6 0h4M3 17h4m6 0h8" />
            <circle cx="14" cy="7" r="3" />
            <circle cx="10" cy="17" r="3" />
        </>
    ),
    addPerson: (
        <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2 20v-1.5c0-6.6 14-6.6 14 0V20m0-10h6m-3-3v6" />
        </>
    ),
    layers: (
        <>
            <path d="m12 3.5 9 5-9 5-9-5 9-5Z" />
            <path d="m3 14 9 5 9-5" />
        </>
    ),
    clip: (
        <path d="M20 11.5 12.2 19.3a5 5 0 0 1-7.1-7.1l8.1-8.1a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4l7.3-7.3" />
    ),
    download: <path d="M12 3v12m-5-5 5 5 5-5M4 20h16" />,
    open: <path d="M14 4h6v6m0-6-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />,
    page: (
        <>
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
            <path d="M14 3v5h5M9 13h6m-6 4h4" />
        </>
    ),
    sheet: (
        <>
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <path d="M4 10h16M4 15h16M10 4v16" />
        </>
    ),
    video: (
        <>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m10 9.5 4.5 2.5-4.5 2.5v-5Z" />
        </>
    ),
    archive: (
        <>
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M12 3v2m0 2v2m0 2v2m-1.5 0h3v3.5a1.5 1.5 0 0 1-3 0V13Z" />
        </>
    ),
    picture: (
        <>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="9.5" r="1.8" />
            <path d="m3 17 5-4.5 4 3.5 3-2.5 6 5" />
        </>
    ),
    retry: <path d="M20 12a8 8 0 1 1-8-8c2.2 0 4.3.9 5.9 2.4L20 8.5M20 3.5v5h-5" />,
};

export type IconName = keyof typeof paths;

export function Icon({ name, className }: { name: IconName; className?: string }) {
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
