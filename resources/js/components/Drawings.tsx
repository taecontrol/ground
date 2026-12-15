const corners = ['nw', 'se', 'sw', 'ne'] as const;

export function Plates() {
    return (
        <div className="plates" aria-hidden="true">
            <svg width="0" height="0">
                <defs>
                    <pattern id="stripes" width="5" height="5" patternUnits="userSpaceOnUse">
                        <path d="M0 5 5 0" fill="none" stroke="currentColor" strokeWidth="1" />
                    </pattern>
                    <pattern id="pins" width="12" height="6" patternUnits="userSpaceOnUse">
                        <path d="M2 1h.1m6 3h.1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
                    </pattern>
                    <g id="slab" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5">
                        <path d="M0 0 150 79 300 0 300 18 150 97 0 18Z" fill="var(--shade)" />
                        <path d="M0 0 150 79V97L0 18Z" fill="url(#stripes)" />
                        <path d="M0 0 150 -79 300 0 150 79Z" fill="var(--face)" />
                        <path d="M0 0 150 -79 300 0 150 79Z" fill="url(#pins)" opacity=".45" />
                    </g>
                </defs>
            </svg>
            {corners.map((corner) => (
                <div key={corner} className={`corner ${corner}`}>
                    <svg viewBox="0 0 300 320" fill="none">
                        <g stroke="currentColor" strokeWidth="1.1" opacity=".75">
                            <path
                                d="M-150 1 450 317M-150 317 450 1M-150 159 450 -157M-150 475 450 159"
                                strokeDasharray="4 6"
                            />
                            <path d="M0 0V340M150 -60V380M300 -60V340" strokeDasharray="4 6" />
                            <path d="M-7 80H7M-7 230H7M143 1H157M143 327H157M293 80H307M293 230H307" />
                        </g>
                        <use href="#slab" y="230" />
                        <use href="#slab" y="155" className="middle" />
                        <use href="#slab" y="80" className="upper" />
                    </svg>
                </div>
            ))}
        </div>
    );
}

function Plate({ y, fill, face }: { y: number; fill: string; face: string }) {
    return (
        <g transform={`translate(0 ${y})`}>
            <path d="M22 22 60 2 98 22v6L60 48 22 28Z" fill={fill} />
            <path d="m22 22 38 20 38-20L60 2Z" fill={face} />
            <path d="M60 42v6" />
        </g>
    );
}

export function Stack({ layers = 3 }: { layers?: 1 | 3 }) {
    return (
        <svg
            className="stack"
            viewBox="0 0 120 100"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            fill="none"
            aria-hidden="true"
        >
            <path
                d="m4 48 111 58m1-58L5 106M4 32l111-58m1 58L5-26"
                stroke="#a4b4e3"
                strokeWidth="1"
                strokeDasharray="2 3"
            />
            <Plate y={46} fill="#99affc" face="#edf2ff" />
            <path d="M22 22v46M98 22v46M60 40v48" strokeDasharray="2.5 3" strokeWidth="1.3" />
            {layers === 1 ? (
                <path d="m22 24 38-20 38 20-38 20Z" strokeDasharray="4 3" />
            ) : (
                <>
                    <Plate y={25} fill="#5278ff" face="#bdcdff" />
                    <Plate y={3} fill="#d6e0ff" face="#ffffff" />
                </>
            )}
        </svg>
    );
}
