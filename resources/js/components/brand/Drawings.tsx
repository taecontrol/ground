import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

const corners = ['nw', 'se', 'sw', 'ne'] as const;

export function Plates() {
    return (
        <div data-plates aria-hidden="true">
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
                <div key={corner} data-corner={corner}>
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
                        <use href="#slab" y="155" data-plate="middle" />
                        <use href="#slab" y="80" data-plate="upper" />
                    </svg>
                </div>
            ))}
        </div>
    );
}

function Plate({ y, fill, face, className }: { y: number; fill: string; face: string; className?: string }) {
    return (
        <g transform={`translate(0 ${y})`}>
            <g className={className}>
                <path d="M22 22 60 2 98 22v6L60 48 22 28Z" fill={fill} />
                <path d="m22 22 38 20 38-20L60 2Z" fill={face} />
                <path d="M60 42v6" />
            </g>
        </g>
    );
}

const landing = 'motion-safe:animate-[land_420ms_cubic-bezier(0.22,0.8,0.22,1)_both]';

export function LandingStack({ landed, className }: { landed: boolean; className?: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 120 100"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            fill="none"
            aria-hidden="true"
        >
            <path
                d="m4 48 18 9.6M116 48l-18 9.6M4 33.47l18-9.6M116 33.47l-18-9.6"
                stroke="#a4b4e3"
                strokeDasharray="2 3"
                strokeWidth="1"
            />
            <Plate y={46} fill="var(--color-plate-edge)" face="var(--color-plate)" />
            <path d="M22 24v44M98 24v44M60 44v44" strokeDasharray="2.5 3" strokeWidth="1.3" />
            {landed ? (
                <>
                    <Plate
                        y={25}
                        fill="var(--color-plate-middle)"
                        face="var(--color-plate-accent)"
                        className={cn(landing, '[animation-delay:60ms]')}
                    />
                    <Plate
                        y={3}
                        fill="var(--color-plate-top)"
                        face="var(--color-surface)"
                        className={cn(landing, '[animation-delay:260ms]')}
                    />
                </>
            ) : (
                <>
                    <path d="m22 45 38-20 38 20-38 20Z" strokeDasharray="4 3" opacity=".6" />
                    <path d="m22 24 38-20 38 20-38 20Z" strokeDasharray="4 3" />
                </>
            )}
        </svg>
    );
}

export function Stack({ layers = 3, className }: { layers?: 1 | 3; className?: string }) {
    const guides = useId();

    return (
        <svg
            className={cn('w-[132px] text-blue max-md:w-[118px]', className)}
            viewBox="0 0 120 100"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            fill="none"
            aria-hidden="true"
        >
            <mask id={guides} maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="100">
                <rect width="120" height="100" fill="white" stroke="none" />
                <path d="M22 24 60 4 98 24 60 44Z M22 24v44M98 24v44M60 44v44" stroke="black" strokeWidth="5" />
            </mask>
            <path
                mask={`url(#${guides})`}
                d="m4 48 111 58m1-58L5 106M4 33.47 60 4 116 33.47"
                stroke="#a4b4e3"
                strokeWidth="1"
                strokeDasharray="2 3"
            />
            <Plate y={46} fill="var(--color-plate-edge)" face="var(--color-plate)" />
            <path d="M22 24v44M98 24v44M60 44v44" strokeDasharray="2.5 3" strokeWidth="1.3" />
            {layers === 1 ? (
                <path d="m22 24 38-20 38 20-38 20Z" strokeDasharray="4 3" />
            ) : (
                <>
                    <Plate y={25} fill="var(--color-plate-middle)" face="var(--color-plate-accent)" />
                    <Plate y={3} fill="var(--color-plate-top)" face="var(--color-surface)" />
                </>
            )}
        </svg>
    );
}

export function Sheets({ count, className }: { count: number; className?: string }) {
    const id = useId();
    const total = Math.max(1, Math.min(count, 12));
    const step = Math.min(43, 145 / total);
    const gap = total === 1 ? 64 : (total - 1) * step;
    const outline = 'M-144 0 0 -72 144 0 0 72Z';

    return (
        <svg
            viewBox={`-350 ${-100 - (128 - gap) / 2} 700 333`}
            fill="none"
            className={cn('overflow-visible text-blue', className)}
            aria-hidden="true"
        >
            <defs>
                <pattern id={`${id}h`} width="5" height="5" patternUnits="userSpaceOnUse">
                    <path d="M0 5 5 0" stroke="currentColor" strokeWidth="1" />
                </pattern>
                <pattern id={`${id}p`} width="16" height="8" patternUnits="userSpaceOnUse">
                    <path d="M2 2h.1m8 4h.1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
                </pattern>
                <linearGradient id={`${id}g`}>
                    <stop offset="0" stopColor="currentColor" stopOpacity="0" />
                    <stop offset=".38" stopColor="currentColor" stopOpacity=".38" />
                    <stop offset=".62" stopColor="currentColor" stopOpacity=".38" />
                    <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
            </defs>
            <g stroke={`url(#${id}g)`} strokeWidth="1.25" strokeDasharray="4 6">
                <path d={`M-515 185 0 -72 515 185M-515 ${gap - 185} 0 ${gap + 72} 515 ${gap - 185}`} />
                <path d={`M-430 ${gap + 143} 0 ${gap - 72} 430 ${gap + 143}M-430 -143 0 72 430 -143`} />
            </g>
            <g stroke="currentColor" strokeWidth="1.4" opacity=".5">
                {[-144, 144].map((x) => (
                    <path
                        key={x}
                        d={`M${x} -47V${gap + 48} M${x - 6} -32h12m-6 -6v12M${x - 6} ${gap + 32}h12m-6 -6v12`}
                        strokeDasharray="3 4"
                    />
                ))}
                {[-288, 288].map((x) => (
                    <path key={x} d={`M${x - 6} -72h12m-6 -6v12M${x - 6} ${gap + 72}h12m-6 -6v12`} />
                ))}
            </g>
            <path d={outline} transform={`translate(0 ${gap + 22})`} fill="var(--color-sky)" opacity=".67" />
            {Array.from({ length: total }, (_, sheet) => {
                const top = sheet === total - 1;
                const dark = sheet % 2 === 1;

                return (
                    <g
                        key={sheet}
                        transform={`translate(0 ${gap - step * sheet})`}
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                    >
                        <g className="motion-safe:animate-[settle_200ms_cubic-bezier(0.22,0.8,0.22,1)_both]">
                            <path
                                d="M-144 0 0 72 144 0v14L0 86 -144 14Z"
                                fill={
                                    top
                                        ? 'var(--color-selected)'
                                        : dark
                                          ? 'var(--color-blue)'
                                          : 'var(--color-plate-edge)'
                                }
                            />
                            <path d="M-144 0 0 72v14L-144 14Z" fill={`url(#${id}h)`} />
                            <path
                                d={outline}
                                fill={
                                    top
                                        ? 'var(--color-surface)'
                                        : dark
                                          ? 'var(--color-plate-accent)'
                                          : 'var(--color-sky)'
                                }
                            />
                            <path d={outline} fill={`url(#${id}p)`} opacity=".35" stroke="none" />
                        </g>
                    </g>
                );
            })}
            {total === 1 && (
                <path d={outline} stroke="currentColor" strokeWidth="1.8" strokeDasharray="6 5" opacity=".75" />
            )}
            <path
                d={`M-144 ${total === 1 ? 0 : 15}V${gap}M144 ${total === 1 ? 0 : 15}V${gap}M0 ${total === 1 ? 72 : 88}V${gap + 72}`}
                stroke="currentColor"
                strokeWidth="1.6"
                strokeDasharray="3 4"
                opacity=".64"
            />
        </svg>
    );
}

export function Drawing({
    dotted = false,
    className,
    children,
}: {
    dotted?: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div
            className={cn(
                'relative isolate mb-[22px] grid place-items-center',
                dotted &&
                    "before:absolute before:inset-x-0 before:-top-[54px] before:-bottom-5 before:-z-1 before:content-[''] before:bg-dots",
                dotted &&
                    'before:[mask-image:radial-gradient(ellipse_closest-side,transparent_25%,#0008_52%,transparent_100%)]',
                className,
            )}
        >
            {children}
        </div>
    );
}
