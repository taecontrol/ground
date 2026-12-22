import { usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Email } from '@/components/ui/Email';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { StepCount } from '@/components/ui/StepCount';
import { accessNotice, useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import type { SharedProps } from '@/types';
import { BackLink } from './BackLink';
import { RaisedButton } from './RaisedButton';
import { AddressHelp, Title } from './Title';

export type RegistrationProblem =
    | 'cancelled'
    | 'setupCancelled'
    | 'wrongAddress'
    | 'noPasskeys'
    | 'setupRejected'
    | 'setupUnconfirmed'
    | 'failure';

interface Props {
    number: number;
    total: number;
    community?: string;
    name: string;
    email: string;
    register: () => Promise<RegistrationProblem | null>;
    back: () => void;
}

export function PasskeyStep({ number, total, community, name, email, register, back }: Props) {
    const { copy } = useLocale();
    const { app_url, search_provider } = usePage<SharedProps>().props;
    const [problem, setProblem] = useState<RegistrationProblem | null>(null);

    async function create() {
        setProblem(null);
        setProblem(await register());
    }

    return (
        <section
            data-snug={problem ? '' : undefined}
            data-crowded
            className={cn(
                'grid w-[min(76%,804px)] flex-none grid-cols-[46%_54%] text-left',
                'max-lg:block max-lg:w-[min(100%,456px)]',
            )}
        >
            <div className="pr-9 max-lg:p-0">
                <StepCount
                    number={number}
                    total={total}
                    className={cn('text-sky short:mb-1', community && 'max-lg:text-center max-md:mb-2.5')}
                />
                <Title className="text-[clamp(42px,4.8vw,62px)] leading-[1.02] max-lg:text-[38px] short:max-lg:text-[32px]">
                    {copy.keyTitle}
                </Title>
                <div className="mt-6 text-[17px] wrap-anywhere max-lg:mt-3.5 short:max-lg:mt-2">
                    <strong className="text-[21px] font-bold">{name}</strong>
                    <Email address={email} className="block text-sky" />
                    {community && <p className="text-[16px] text-sky">{community}</p>}
                </div>
            </div>
            <div
                className={cn(
                    'border-l border-[#809aff] pl-[clamp(24px,4vw,52px)]',
                    'max-lg:mt-[22px] max-lg:border-t max-lg:border-l-0 max-lg:px-0 max-lg:pt-5',
                    'short:leading-[1.35] short:max-lg:mt-2.5 short:max-lg:pt-2.5',
                )}
            >
                <div className="flex gap-3.5">
                    <Icon name="eye" className="mt-0.5 size-[22px]" />
                    <p className="text-sky max-md:tracking-[0.01em]">{accessNotice(copy, search_provider)}</p>
                </div>
                <div className="mt-[22px] flex gap-3.5 max-md:mt-4 short:max-md:mt-2">
                    <Icon name="device" className="mt-0.5 size-[22px]" />
                    <p className="text-[17px] text-white max-md:tracking-[0.01em] short:text-[16px]">{copy.split}</p>
                </div>
                <div className="shallow:grid shallow:grid-cols-[minmax(0,1fr)_auto] shallow:items-center shallow:gap-x-4">
                    <RaisedButton
                        label={copy.register}
                        icon="key"
                        describedBy={problem ? 'passkey-error' : undefined}
                        className="short:mt-3"
                        onPress={create}
                    />
                    {problem && (
                        <Message
                            problem
                            id="passkey-error"
                            className="mx-auto mt-5 max-w-[456px] short:mt-3 shallow:col-span-full"
                        >
                            {problem === 'wrongAddress' ? <AddressHelp address={app_url} /> : copy[problem]}
                        </Message>
                    )}
                    <BackLink
                        className="short:mt-1 shallow:col-start-2 shallow:row-start-1 shallow:mt-3"
                        onPress={back}
                    />
                </div>
            </div>
        </section>
    );
}
