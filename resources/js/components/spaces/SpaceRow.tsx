import { Icon } from '@/components/ui/Icon';
import { RowText } from '@/components/ui/Row';
import type { SharedProps } from '@/types';
import { Access } from './Access';

type OwnSpace = NonNullable<SharedProps['spaces']>[number];

export const spaceRow =
    'flex min-h-[60px] w-full items-center gap-3 rounded-button px-1 py-2.5 text-left leading-[1.38] wrap-anywhere hover:bg-tint focus-visible:-outline-offset-2 disabled:pointer-events-none';

export function SpaceRowText({ space, status }: { space: OwnSpace; status?: string | null }) {
    return (
        <>
            <span className="inline-flex text-sub">
                <Access compact visibility={space.visibility} />
            </span>
            <RowText title={space.name}>
                {(status ?? space.purpose) && (
                    <span className="text-[14.5px] font-normal text-sub">{status ?? space.purpose}</span>
                )}
            </RowText>
            <Icon name="next" className="size-4 text-sub" />
        </>
    );
}
