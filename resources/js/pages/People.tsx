import { Head, usePage } from '@inertiajs/react';
import { Directory } from '@/components/people/Directory';
import { Bone, Loading } from '@/components/ui/Loading';
import { useLocale } from '@/i18n/locale';
import { Inside } from '@/layouts/Inside';
import { cn } from '@/lib/cn';
import type { Listing, SharedProps } from '@/types';

export default function People() {
    const { listing, is_admin, community, person } = usePage<SharedProps & { listing?: Listing }>().props;
    const { copy } = useLocale();
    const admin = listing?.is_admin ?? is_admin === true;
    return (
        <Inside admin={admin} fills>
            <Head title={copy.members + ' · Ground'} />
            {listing ? (
                <Directory listing={listing} community={community ?? ''} viewer={person!.id} />
            ) : (
                <>
                    <header className="flex flex-wrap items-center gap-2 px-5 py-4 max-md:pt-2.5 max-md:pb-1.5 md:border-b md:border-rule md:px-[clamp(22px,2.5vw,38px)] md:py-5">
                        <h1 className={cn('mr-auto max-md:text-[24px]', admin && 'max-md:w-full')}>{copy.members}</h1>
                        <div className={cn('flex items-center gap-3', admin && 'h-10 max-md:h-11')}>
                            <Bone className="h-[34px] w-[122px] rounded-button" />
                            {admin && <Bone className="w-16" />}
                        </div>
                    </header>
                    <Loading shape="members" />
                </>
            )}
        </Inside>
    );
}
