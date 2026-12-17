import type { ReactNode } from 'react';
import { Page } from '@/components/ui/Page';
import { StepCount } from '@/components/ui/StepCount';
import { TextField } from '@/components/ui/TextField';
import { useLocale } from '@/i18n/locale';
import { cn } from '@/lib/cn';
import { BackLink } from './BackLink';
import { RaisedButton } from './RaisedButton';
import { Title } from './Title';

export const questionLead = 'mb-4 text-[17px] wrap-anywhere text-sky max-md:text-[15px]';

interface Props {
    number: number;
    total: number;
    context?: string;
    onNext: () => void;
    onBack?: () => void;
    children: ReactNode;
}

export function Question({ number, total, context, onNext, onBack, children }: Props) {
    const { copy } = useLocale();

    return (
        <Page className={cn('max-w-[456px]', !onBack && 'lg:pb-[58px]')}>
            <StepCount number={number} total={total} className="text-sky max-md:mb-2.5 short:mb-1" />
            {context && (
                <p data-snug data-crowded className={cn(questionLead, 'text-balance short:mb-1')}>
                    {context}
                </p>
            )}
            {children}
            <div className={onBack ? 'shallow:flex shallow:items-center shallow:gap-4' : undefined}>
                <RaisedButton label={copy.next} icon="back" className="short:mt-3" trailing onPress={onNext} />
                {onBack && <BackLink className="short:mt-2 shallow:mt-3" onPress={onBack} />}
            </div>
        </Page>
    );
}

interface PersonProps {
    number: number;
    total: number;
    context: string;
    person: string;
    email: string;
    personError: string | null;
    emailError: string | null;
    onPerson: (value: string) => void;
    onEmail: (value: string) => void;
    onNext: () => void;
    onBack: () => void;
}

export function PersonQuestion({
    number,
    total,
    context,
    person,
    email,
    personError,
    emailError,
    onPerson,
    onEmail,
    onNext,
    onBack,
}: PersonProps) {
    const { copy } = useLocale();

    return (
        <Question number={number} total={total} context={context} onNext={onNext} onBack={onBack}>
            <Title>{copy.who}</Title>
            <TextField
                name="person"
                label={copy.person}
                surface="outside"
                className="mt-[22px] max-md:mt-[18px] short:max-md:mt-2 shallow:grid shallow:grid-cols-[7rem_minmax(0,1fr)] shallow:items-center"
                errorClassName="max-md:text-[15px]"
                autoComplete="name"
                maxLength={120}
                value={person}
                error={personError}
                onChange={onPerson}
                onSubmit={onNext}
            />
            <TextField
                name="email"
                type="email"
                label={copy.email}
                surface="outside"
                className="mt-[18px] max-md:mt-3.5 short:max-md:mt-2 shallow:grid shallow:grid-cols-[7rem_minmax(0,1fr)] shallow:items-center"
                errorClassName="max-md:text-[15px]"
                autoComplete="email"
                maxLength={254}
                value={email}
                error={emailError}
                help={copy.help}
                onChange={onEmail}
                onSubmit={onNext}
            />
        </Question>
    );
}
