import { Page } from '@/components/ui/Page';
import { useLocale } from '@/i18n/locale';
import { RaisedLink } from './RaisedButton';
import { Domain, Title } from './Title';

interface Props {
    title: string;
    code?: number;
    leadsHome?: boolean;
}

export function Standstill({ title, code, leadsHome = false }: Props) {
    const { copy } = useLocale();

    return (
        <Page className="max-w-[456px]">
            {code !== undefined && <Domain>{code}</Domain>}
            <Title>{title}</Title>
            {leadsHome && <RaisedLink href="/" label={copy.goHome} className="mt-9" />}
        </Page>
    );
}
