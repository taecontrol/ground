import { Head, usePage } from '@inertiajs/react';
import { OpeningNote } from '@/components/notes/OpeningNote';
import { Bone, Loading } from '@/components/ui/Loading';
import { useLocale } from '@/i18n/locale';
import { goBack, stepBack } from '@/lib/overlay';
import type { OpeningNote as Opening, SharedProps } from '@/types';
import { SpaceHeading } from './SpaceHeader';

export function OpeningSpace() {
    const { url, props } = usePage<SharedProps & { opening?: Opening }>();
    const { copy } = useLocale();
    const { opening } = props;
    const space = props.spaces?.find(({ id }) => url.split(/[?#]/)[0] === `/spaces/${id}`);
    const leave = () => goBack(() => stepBack('/'));

    if (opening)
        return (
            <>
                <Head title={copy.notes + ' · Ground'} />
                <div className="h-[86px] flex-none border-b border-rule px-7 pt-8 max-[1090px]:hidden">
                    <Bone className="h-5 w-56" />
                </div>
                <div className="flex min-h-80 flex-1">
                    <div className="flex w-[clamp(310px,31%,410px)] flex-none flex-col border-r border-rule pt-16 max-[1090px]:hidden">
                        <Loading shape="notes" />
                    </div>
                    <OpeningNote {...opening} backLabel={copy.back} onBack={leave} onClose={leave} />
                </div>
            </>
        );

    return (
        <>
            <Head title={`${space?.name ?? copy.spaces} · Ground`} />
            <SpaceHeading space={space} />
            <div className="flex flex-none items-center px-7 py-3 max-md:min-h-12 max-md:px-3 max-md:pt-0 max-md:pb-1">
                <Bone className="h-[34px] w-[232px] rounded-button bg-tint" />
            </div>
            <Loading shape="notes" />
        </>
    );
}
