import { Button } from '@ui-sdk/react/button';
import { useLocale } from '@/i18n/locale';
import { Icon, type IconName } from './Icon';

interface Props {
    label: string;
    icon: IconName;
    trailing?: boolean;
    describedBy?: string;
    onPress: () => Promise<unknown> | void;
}

export function PrimaryButton({ label, icon, trailing = false, describedBy, onPress }: Props) {
    const { copy } = useLocale();

    return (
        <Button
            className="primary"
            aria-describedby={describedBy}
            pendingAnnouncement={copy.confirming}
            onClick={() => onPress()}
        >
            {(state) =>
                state.pending ? (
                    <>
                        <Icon name="spin" className="spin" />
                        {copy.confirming}
                    </>
                ) : trailing ? (
                    <>
                        {label}
                        <Icon name={icon} className="forward" />
                    </>
                ) : (
                    <>
                        <Icon name={icon} />
                        {label}
                    </>
                )
            }
        </Button>
    );
}
