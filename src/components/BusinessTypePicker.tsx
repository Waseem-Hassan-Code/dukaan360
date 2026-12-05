import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { alpha, coloredShadow, colors, enterUp, radius, shadows, space } from '@/theme';
import { ClayButton, Field, Icon, PressableScale, Sheet, Text, type IconName } from '@/components/ui';
import { useSettings } from '@/state/settings';
import { successFeedback } from '@/state/feedback';
import { BUSINESS_TYPES, type BusinessType } from '@/lib/business';
import { t } from '@/i18n';

function Choice({
  icon,
  color,
  title,
  description,
  selected,
  onPress,
}: {
  icon: IconName;
  color: string;
  title: string;
  description: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic
      pressedScale={0.97}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={title}
    >
      <View style={[styles.choice, selected && { borderColor: color, backgroundColor: alpha(color, 0.1) }]}>
        <View style={[styles.icon, { backgroundColor: selected ? color : alpha(color, 0.14) }, selected && { boxShadow: coloredShadow(color, 0.5) }]}>
          <Icon name={icon} size={24} color={selected ? colors.white : color} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong">{title}</Text>
          <Text variant="caption" tone="muted">
            {description}
          </Text>
        </View>
        <View style={[styles.radio, selected && { borderColor: color }]}>
          {selected ? <View style={[styles.radioDot, { backgroundColor: color }]} /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

/**
 * Shop or wholesaler; and for wholesalers, a wholesale shop or a distribution
 * agency (with the brands it distributes).
 */
export function BusinessTypePicker({
  value,
  brands,
  onChange,
  onBrandsChange,
}: {
  value: BusinessType | null;
  brands: string;
  onChange: (t: BusinessType) => void;
  onBrandsChange: (b: string) => void;
}) {
  const wholesaleSide = value === 'wholesale' || value === 'distributor';
  return (
    <View style={{ gap: space.md }}>
      <Choice
        icon="storefront-outline"
        color={colors.primary}
        title={t('I run a shop')}
        description={t('Convenience store, grocery, pharmacy, mart or any retail shop.')}
        selected={value === 'retail'}
        onPress={() => onChange('retail')}
      />
      <Choice
        icon="truck-outline"
        color={colors.teal}
        title={t('I\'m a wholesaler')}
        description={t('You sell in bulk to other shops.')}
        selected={wholesaleSide}
        onPress={() => {
          if (!wholesaleSide) onChange('wholesale');
        }}
      />
      {wholesaleSide ? (
        <Animated.View entering={enterUp()} style={styles.sub}>
          <Text variant="label" tone="soft">
            {t('Which describes you?')}
          </Text>
          <Choice
            icon="warehouse"
            color={colors.teal}
            title={t(BUSINESS_TYPES.wholesale.label)}
            description={t(BUSINESS_TYPES.wholesale.description)}
            selected={value === 'wholesale'}
            onPress={() => onChange('wholesale')}
          />
          <Choice
            icon="truck-delivery-outline"
            color={colors.plum}
            title={t(BUSINESS_TYPES.distributor.label)}
            description={t(BUSINESS_TYPES.distributor.description)}
            selected={value === 'distributor'}
            onPress={() => onChange('distributor')}
          />
          {value === 'distributor' ? (
            <Animated.View entering={enterUp()}>
              <Field
                label={t('Brands or companies you distribute')}
                value={brands}
                onChangeText={onBrandsChange}
                placeholder={t('e.g. Nestlé, Sufi, Unilever')}
                icon="tag-multiple-outline"
                hint={t('Shown on your bills. You can change it later.')}
              />
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

export function BusinessTypeSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, update } = useSettings();
  const [type, setType] = useState<BusinessType | null>(settings.businessType);
  const [brands, setBrands] = useState(settings.brands);
  useEffect(() => {
    if (visible) {
      setType(settings.businessType);
      setBrands(settings.brands);
    }
  }, [visible, settings.businessType, settings.brands]);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Type of business')}
      subtitle={t('Sets defaults such as retail or wholesale prices at the till')}
      footer={
        <ClayButton
          label={t('Save')}
          icon="check"
          full
          disabled={!type}
          onPress={() => {
            if (!type) return;
            update({ businessType: type, brands: brands.trim() });
            successFeedback();
            onClose();
          }}
        />
      }
    >
      <BusinessTypePicker value={type} brands={brands} onChange={setType} onBrandsChange={setBrands} />
    </Sheet>
  );
}


const styles = StyleSheet.create({
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
  icon: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.faint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  sub: { gap: space.md, paddingStart: space.lg, borderStartWidth: 3, borderColor: alpha(colors.teal, 0.25), marginStart: space.md },
});
