import { IconButton } from '@/components/ui/IconButton';
import { Bone, Loading } from '@/components/ui/Loading';
import { fill, useLocale } from '@/i18n/locale';
import { useLost } from '@/lib/lostVisit';

interface Props {
    number: number;
    title?: string;
    backLabel: string;
    onBack: () => void;
    onClose: () => void;
}

export function OpeningNote({ number, title, backLabel, onBack, onClose }: Props) {
    const { copy } = useLocale();
    const lost = useLost()?.retry !== undefined;

    return (
        <article aria-busy={!lost} className="@container flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex min-h-16 flex-none items-center gap-x-2 border-b border-rule px-6 py-2 text-[14px] @max-[580px]:min-h-14 @max-[580px]:gap-x-1 @max-[580px]:px-3 @max-[580px]:py-1">
                <IconButton
                    icon="back"
                    label={backLabel}
                    hint
                    onClick={onBack}
                    className="size-10 min-[1090px]:hidden"
                />
                <span className="font-semibold">{fill(copy.noteNumber, { n: String(number) })}</span>
                <IconButton
                    icon="close"
                    label={copy.closeNote}
                    hint
                    className="ml-auto size-10 max-[1090px]:hidden"
                    onClick={onClose}
                />
            </div>
            <div className="mx-auto flex min-h-0 w-full max-w-[826px] flex-1 flex-col px-11 pt-7 @max-[680px]:px-6 @max-[580px]:px-5 @max-[580px]:pt-5">
                <div className="flex h-[21px] flex-none items-center">
                    <Bone className="h-2.5 w-28" />
                </div>
                <h2 className="mt-2 mb-2 flex-none text-[31px] leading-[1.18] font-bold tracking-[-0.025em] wrap-anywhere @max-[580px]:text-[25px]">
                    {title === undefined ? <Bone className="my-1.5 h-6 w-[62%]" /> : title.trim() || copy.untitled}
                </h2>
                <Loading shape="text" className="pt-6" />
            </div>
        </article>
    );
}
