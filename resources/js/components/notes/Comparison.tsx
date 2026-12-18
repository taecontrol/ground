import { Mark, Node, type JSONContent } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { EditorContent, useEditor } from '@tiptap/react';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useLocale } from '@/i18n/locale';
import type { NoteCitation, ShownNote } from '@/types';
import { Citations, redrawCitations, titlesOf } from './citations';
import { hunks, noteExtensions } from './editor';
import type { Snapshot } from './NoteHistory';
import { noteText } from './noteText';
import { same } from './saving';

type Change = 'del' | 'ins';
const words = (text: string) => text.match(/[\p{L}\p{M}\p{N}_]+|\s+|[^\s]/gu) ?? [];

function changes<T>(a: T[], b: T[], key: (value: T) => string) {
    const parts: { removed: T[]; added: T[]; kept: T[] }[] = [];
    let start = 0;
    for (const h of hunks(a.map(key), b.map(key))) {
        parts.push({ kept: a.slice(start, h.a[0]), removed: a.slice(...h.a), added: b.slice(...h.b) });
        start = h.a[1];
    }
    parts.push({ kept: a.slice(start), removed: [], added: [] });
    return parts;
}

function inline(before: string, after: string) {
    return changes(words(before), words(after), (word) => word).flatMap(({ kept, removed, added }) =>
        [
            { text: kept.join(''), tag: undefined },
            { text: removed.join(''), tag: 'del' as const },
            { text: added.join(''), tag: 'ins' as const },
        ].filter((part) => part.text),
    );
}

function block(content: JSONContent[], tag: Change): JSONContent[] {
    return content.length ? [{ type: tag + 'Block', content }] : [];
}

function plain(node: JSONContent) {
    return (
        node.type === 'paragraph' &&
        node.content?.length === 1 &&
        node.content[0].type === 'text' &&
        !node.content[0].marks?.length &&
        !node.content[0].text?.includes('#')
    );
}

function compare(a: JSONContent[], b: JSONContent[]): JSONContent[] {
    return changes(a, b, (node) => JSON.stringify(node)).flatMap(({ kept, removed, added }) => {
        const result = [...kept];
        let i = 0;
        while (i < removed.length && i < added.length && plain(removed[i]) && plain(added[i])) {
            const parts = inline(removed[i].content?.[0].text ?? '', added[i].content?.[0].text ?? '');
            result.push({
                type: 'paragraph',
                content: parts.map(({ tag, text }) => ({ type: 'text', text, marks: tag ? [{ type: tag }] : [] })),
            });
            i++;
        }
        return [...result, ...block(removed.slice(i), 'del'), ...block(added.slice(i), 'ins')];
    });
}

function Body({ before, after, citations }: { before: Snapshot; after: Snapshot; citations: NoteCitation[] }) {
    const { copy } = useLocale();
    const titles = useRef(titlesOf([]));
    titles.current = titlesOf(before === after ? citations : [...before.citations, ...citations]);
    const options = useMemo(() => {
        const extensions = noteExtensions(false, copy);
        const parser = new MarkdownManager({ extensions });
        const a = parser.parse(before.body).content ?? [];
        const b = parser.parse(after.body).content ?? [];
        const annotations = (['del', 'ins'] as const).flatMap((tag) => {
            const label = tag === 'del' ? copy.removedText : copy.addedText;
            return [
                Mark.create({ name: tag, renderHTML: () => [tag, { 'aria-label': label }, 0] }),
                Node.create({
                    name: tag + 'Block',
                    group: 'block',
                    content: 'block+',
                    renderHTML: () => [tag, { 'aria-label': label, 'data-block': '' }, 0],
                }),
            ];
        });
        return {
            extensions: [
                ...extensions,
                ...annotations,
                Citations.configure({
                    titles: () => titles.current,
                    untitled: () => copy.untitled,
                    onOpen: (number) => window.location.assign(`/notes/${number}`),
                }),
            ],
            content: { type: 'doc', content: compare(a, b) },
            editable: false,
            editorProps: { attributes: { 'aria-label': copy.noteText, 'aria-readonly': 'true' } },
            immediatelyRender: true,
        };
    }, [before, after, copy]);
    const editor = useEditor(options, [options]);
    useLayoutEffect(() => {
        if (editor) redrawCitations(editor.view);
    }, [editor, citations]);
    useLayoutEffect(() => {
        if (!editor) return;
        for (const box of editor.view.dom.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
            box.disabled = true;
    }, [editor]);
    return <EditorContent editor={editor} className={noteText} />;
}

interface Props {
    selected: Snapshot;
    other: Snapshot;
    current: Snapshot;
    live: ShownNote;
    label: (item: Snapshot) => string;
}

export function Comparison({ selected, other, current, live, label }: Props) {
    const { copy } = useLocale();
    const [before, after] = selected.text_version < other.text_version ? [selected, other] : [other, selected];
    const single = selected === other;
    const latest = after === current && live.text_version >= current.text_version ? live.citations : after.citations;
    const tags = changes(before.tags, after.tags, (tag) => tag);
    return (
        <article className="mx-auto w-full max-w-[826px] px-11 pt-8 pb-20 wrap-anywhere motion-safe:animate-[dock_180ms_ease-out_both] @max-[680px]:px-6 @max-[580px]:px-5 @max-[580px]:pt-5 [&_:is(ins,del)]:rounded-[5px] [&_:is(ins,del)]:box-decoration-clone [&_:is(ins,del)]:px-1 [&_:is(ins,del)]:py-px [&_[data-block]]:block [&_[data-block]]:p-2 [&_del]:bg-blush [&_del]:text-red [&_del+ins]:ml-1 [&_ins]:bg-sky [&_ins]:text-deep [&_ins]:decoration-blue [&_ins]:underline-offset-[3px]">
            <h2 className="text-[31px] leading-[1.18] font-bold tracking-[-0.025em] text-balance @max-[580px]:text-[25px]">
                {inline(before.title || copy.untitled, after.title || copy.untitled).map(({ tag: Tag, text }, i) =>
                    Tag ? <Tag key={i}>{text}</Tag> : text,
                )}
            </h2>
            <div
                aria-live="polite"
                className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-sub @max-[580px]:text-[13px]"
            >
                {single ? (
                    copy.onlyVersion
                ) : (
                    <>
                        <span>
                            <strong className="font-semibold text-red">{copy.beforeVersion}</strong> {label(before)}
                        </span>
                        <span>
                            <strong className="font-semibold text-blue">{copy.afterVersion}</strong> {label(after)}
                            {after === current ? ' · ' + copy.currentVersion : ''}
                        </span>
                        {same(before, after) && <span>{copy.noDifferences}</span>}
                    </>
                )}
            </div>
            <div className="mt-3.5 flex flex-wrap gap-1.5 text-[14px] font-medium text-sub empty:hidden [&>*]:rounded-small! [&>*]:px-2.5! [&>*]:py-1!">
                {tags.flatMap(({ kept, removed, added }, i) => [
                    ...kept.map((tag) => (
                        <span className="bg-tint" key={i + '=' + tag}>
                            {tag}
                        </span>
                    )),
                    ...removed.map((tag) => <del key={i + '-' + tag}>{tag}</del>),
                    ...added.map((tag) => <ins key={i + '+' + tag}>{tag}</ins>),
                ])}
            </div>
            <div className="mt-5 border-t border-rule pt-5">
                <Body before={before} after={after} citations={latest} />
            </div>
        </article>
    );
}
