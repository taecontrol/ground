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

function literalWords(words: string): string {
    return words
        .replace(/[\\`*_[\]~|]/g, '\\$&')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;');
}

export function literal(text: string): string {
    return text
        .replaceAll('\r\n', '\n')
        .split(/\n{2,}/)
        .map((paragraph) =>
            paragraph
                .split('\n')
                .map((line) => {
                    const parts = line.trimEnd().split(address);

                    return literalLine(parts.map((part, at) => (at % 2 ? part : literalWords(part))).join(''));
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

export function noteFrom({ title, text, files }: Shared): { title: string; body: string } {
    const first = text.split('\n')[0].replace(/^https?:\/\/(?:www\.)?/, '');
    const named = title || cut(first.trim(), LONGEST_FIRST_LINE) || files[0]?.name || '';

    return {
        title: cut(named.replace(/\p{Cc}+/gu, ' '), LONGEST_TITLE),
        body: text === named ? '' : literal(text),
    };
}
