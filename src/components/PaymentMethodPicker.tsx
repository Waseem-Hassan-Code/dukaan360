import { StyleSheet, View } from 'react-native';
import { colors, radius, shadows, space } from '@/theme';
import { Icon, PressableScale, Text, type IconName } from '@/components/ui';
import { tapFeedback } from '@/state/feedback';
import type { PaymentMethod } from '@/db/types';
import { t } from '@/i18n';

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string; icon: IconName }> = [
  { value: 'cash', label: t('Cash'), icon: 'cash' },
  { value: 'card', label: t('Card'), icon: 'credit-card-outline' },
  { value: 'mobile', label: t('Mobile wallet'), icon: 'cellphone' },
  { value: 'bank', label: t('Bank transfer'), icon: 'bank-outline' },
  { value: 'cheque', label: t('Cheque'), icon: 'checkbook' },
  { value: 'other', label: t('Other'), icon: 'dots-horizontal-circle-outline' },
];

export function PaymentMethodPicker({
  value,
  onChange,
  accent = colors.primary,
  exclude = [],
}: {
  value: PaymentMethod;
  onChange: (m: PaymentMethod) => void;
  accent?: string;
  exclude?: PaymentMethod[];
}) {
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {PAYMENT_METHODS.filter((m) => !exclude.includes(m.value)).map((m) => {
        const active = m.value === value;
        return (
          <PressableScale
            key={m.value}
            style={styles.wrap}
            pressedScale={0.95}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={m.label}
            onPress={() => {
              if (!active) tapFeedback();
              onChange(m.value);
            }}
          >
            <View
              style={[
                styles.item,
                active
                  ? {
                      backgroundColor: accent,
                      boxShadow: `4px 8px 16px ${accent}55, inset 0px 1px 0px 0px rgba(255,255,255,0.45), inset -3px -4px 8px rgba(0,0,0,0.16), inset 3px 3px 6px rgba(255,255,255,0.3)`,
                    }
                  : null,
              ]}
            >
              <Icon name={m.icon} size={22} color={active ? colors.white : colors.inkSoft} />
              <Text variant="label" color={active ? colors.white : colors.inkSoft} numberOfLines={1}>
                {m.label}
              </Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  wrap: { flexBasis: '30%', flexGrow: 1 },
  item: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
});
