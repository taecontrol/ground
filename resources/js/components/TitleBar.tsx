import { BrandLink } from '@/components/brand/Brand';

export function TitleBar({ community }: { community: string | null }) {
    return (
        <div className="fixed top-0 left-[env(titlebar-area-x,0px)] z-2 hidden h-[env(titlebar-area-height,33px)] w-[env(titlebar-area-width,100%)] items-center gap-2.5 px-3.5 app-drag wco:flex max-md:wco:hidden">
            <BrandLink className="px-0 text-[16px] app-no-drag [&>svg]:w-[19px]" />
            <span className="min-w-0 truncate border-l border-edge pl-2.5 text-[14px] font-semibold">{community}</span>
        </div>
    );
}
