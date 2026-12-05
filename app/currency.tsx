import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { colors, radius, space } from '@/theme';
import { Field, Header, Icon, PressableScale, Screen, Text } from '@/components/ui';
import { CURRENCIES } from '@/lib/currencies';
import { formatMoney } from '@/lib/money';
import { useSettings } from '@/state/settings';
import { t } from '@/i18n';

export default function CurrencyPicker() {
  const { settings, update, locale } = useSettings();
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = s
      ? CURRENCIES.filter((c) => c.code.toLowerCase().includes(s) || c.name.toLowerCase().includes(s))
      : CURRENCIES;
    // Current currency first.
    return [...all].sort((a, b) => (a.code === settings.currency ? -1 : b.code === settings.currency ? 1 : 0));
  }, [q, settings.currency]);

  return (
    <Screen>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header title={t('Currency')} subtitle={t('Prices and receipts use this currency')} back />
        <Field value={q} onChangeText={setQ} placeholder={t('Search by code or name')} icon="magnify" autoCorrect={false} />
      </View>
      <FlatList
        data={list}
        keyExtractor={(c) => c.code}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.lg, gap: space.sm }}
        initialNumToRender={20}
        renderItem={({ item }) => {
          const selected = item.code === settings.currency;
          return (
            <PressableScale
              pressedScale={0.98}
              haptic
              accessibilityState={{ selected }}
              onPress={() => {
                update({ currency: item.code, decimals: item.digits });
                router.back();
              }}
            >
              <View style={[styles.row, selected && styles.selected]}>
                <View style={[styles.code, selected && { backgroundColor: colors.primary }]}>
                  <Text variant="label" tone={selected ? 'white' : 'ink'}>
                    {item.code}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{item.name}</Text>
                  <Text variant="caption" tone="muted">
                    {formatMoney(1234567, { currency: item.code, decimals: item.digits, locale })}
                  </Text>
                </View>
                {selected ? <Icon name="check-circle" color={colors.primary} /> : null}
              </View>
            </PressableScale>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.primarySoft },
  code: {
    width: 54,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunken,
  },
});
