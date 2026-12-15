import { forwardRef } from 'react';

export function Mark() {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
            <path d="M1 9a1.5 1.5 0 0 1 2.17-1.34L9 10.58V29l-5.79-2.89A4 4 0 0 1 1 22.53Z" />
            <path d="M13 10a6 6 0 0 1 2.67-5L19.5 2.45A1.6 1.6 0 0 1 22 3.78V18a7 7 0 0 1-2.8 5.6L13 28.25Z" />
            <path d="M26 10.5 29 9a1.38 1.38 0 0 1 2 1.24V22a4 4 0 0 1-3 3.88l-6 1.5A12 12 0 0 0 26 18Z" />
        </svg>
    );
}

export function Logo() {
    return (
        <>
            <Mark />
            <span>Ground</span>
        </>
    );
}

export const Brand = forwardRef<HTMLDivElement>(function Brand(_props, ref) {
    return (
        <div className="brand" ref={ref}>
            <Logo />
        </div>
    );
});
