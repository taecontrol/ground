import type { Shared } from '@/lib/shared';

const LONGEST_TITLE = 200;
const LONGEST_FIRST_LINE = 80;
const blockMarker = /^(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|-(?=-{2,}\s*$)|=+(?=\s*$)|\d{1,9}(?=[.)](?:\s|$)))/;
const address = /(https?:\/\/[^\s<>]+)/;

export function literalLine(line: string): string {
    if (/^[ \t]/.test(line)) {
        return `&#${line.charCodeAt(0)};${line.slice(1)}`;
    }

    return line.replace(blockMarker, (marker: string) => (/\d/.test(marker) ? `${marker}\\` : `\\${marker}`));
}

const entities = (run: string) => run.replace(/[ \t]/g, (space) => `&#${space.charCodeAt(0)};`);

function literalWords(words: string): string {
    return words
        .replace(/[\\`*_[\]~|]/g, '\\$&')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;');
}

export function literal(text: string): string {
    return text
        .replace(/\n(?:[ \t]*\n)+/g, (blank) => '\n\n'.repeat(blank.split('\n').length - 2))
        .split('\n\n')
        .map((paragraph) =>
            paragraph
                .split('\n')
                .map((line) => {
                    const parts = line.split(address);
                    const words = parts.map((part, at) => (at % 2 ? part : literalWords(part))).join('');

                    return literalLine(words).replace(/[ \t]+$/, entities);
                })
                .join('  \n'),
        )
        .join('\n\n');
}

function cut(line: string, limit: number): string {
    const letters = Array.from(line);

    return letters.length <= limit
        ? line
        : letters
              .slice(0, limit - 1)
              .join('')
              .trimEnd() + '…';
}

export function noteFrom({ title, text, files }: Omit<Shared, 'note'>): { title: string; body: string } {
    const first = text.split('\n')[0].replace(/^https?:\/\/(?:www\.)?/, '');
    const named = title || cut(first.trim(), LONGEST_FIRST_LINE) || files[0]?.name || '';

    const shown = cut(named.replace(/\p{Cc}+/gu, ' '), LONGEST_TITLE);

    return { title: shown, body: text === shown ? '' : literal(text) };
}
