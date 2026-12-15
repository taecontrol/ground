import { Button } from '@ui-sdk/react/button';
import { useLocale } from '@/i18n/locale';
import { Icon, type IconName } from './Icon';

interface Props {
    label: string;
    icon: IconName;
    trailing?: boolean;
    describedBy?: string;
    pendingLabel?: string;
    onPress: () => Promise<unknown> | void;
}

export function PrimaryButton({ label, icon, trailing = false, describedBy, pendingLabel, onPress }: Props) {
    const { copy } = useLocale();
    const pending = pendingLabel ?? copy.confirming;

    return (
        <Button
            className="primary"
            aria-describedby={describedBy}
            pendingAnnouncement={pending}
            onClick={() => onPress()}
        >
            {(state) =>
                state.pending ? (
                    <>
                        <Icon name="spin" className="spin" />
                        {pending}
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
