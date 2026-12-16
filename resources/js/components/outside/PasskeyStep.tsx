import { useState } from 'react';
import { Email } from '@/components/ui/Email';
import { Icon } from '@/components/ui/Icon';
import { Message } from '@/components/ui/Message';
import { StepCount } from '@/components/ui/StepCount';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { BackLink } from './BackLink';
import { RaisedButton } from './RaisedButton';
import { Title } from './Title';

interface Props {
    number: number;
    total: number;
    name: string;
    email: string;
    register: () => Promise<boolean>;
    back: () => void;
}

export function PasskeyStep({ number, total, name, email, register, back }: Props) {
    const { copy } = useLocale();
    const [cancelled, setCancelled] = useState(false);

    async function create() {
        setCancelled(false);
        if (!(await register())) {
            setCancelled(true);
        }
    }

    return (
        <section
            data-snug={cancelled ? '' : undefined}
            data-crowded={cancelled ? '' : undefined}
            className={cn(
                'grid w-[min(76%,804px)] flex-none grid-cols-[46%_54%] text-left',
                'max-lg:block max-lg:w-[min(100%,456px)]',
            )}
        >
            <div className="pr-9 max-lg:p-0">
                <StepCount number={number} total={total} className="text-sky" />
                <Title className="text-[clamp(42px,4.8vw,62px)] leading-[1.02] max-lg:text-[38px]">
                    {copy.keyTitle}
                </Title>
                <div className="mt-6 text-[17px] wrap-anywhere max-lg:mt-3.5">
                    <strong className="text-[21px] font-[590]">{name}</strong>
                    <Email address={email} className="block text-sky" />
                </div>
            </div>
            <div
                className={cn(
                    'border-l border-[#809aff] pl-[clamp(24px,4vw,52px)]',
                    'max-lg:mt-[22px] max-lg:border-t max-lg:border-l-0 max-lg:px-0 max-lg:pt-5',
                    cancelled && 'short:max-lg:mt-3 short:max-lg:pt-3',
                )}
            >
                <div className="flex gap-3.5">
                    <Icon name="eye" className="mt-0.5 size-[22px]" />
                    <p className="text-sky max-md:tracking-[0.01em]">{copy.operatorAccess}</p>
                </div>
                <div className="mt-[22px] flex gap-3.5 max-md:mt-4">
                    <Icon name="device" className="mt-0.5 size-[22px]" />
                    <p className="text-[17px] text-white max-md:tracking-[0.01em]">{copy.split}</p>
                </div>
                <RaisedButton
                    label={copy.register}
                    icon="key"
                    describedBy={cancelled ? 'passkey-error' : undefined}
                    className={cn(cancelled && 'short:mt-[18px]')}
                    onPress={create}
                />
                {cancelled && (
                    <Message problem id="passkey-error" className="mx-auto mt-5 max-w-[456px]">
                        {copy.cancelled}
                    </Message>
                )}
                <BackLink className={cn(cancelled && 'short:mt-1.5')} onPress={back} />
            </div>
        </section>
    );
}
