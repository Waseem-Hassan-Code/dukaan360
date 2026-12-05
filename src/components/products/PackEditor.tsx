import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutLeft } from 'react-native-reanimated';
import { router } from 'expo-router';
import { enterItem, layoutTransition, radius, space } from '@/theme';
import { Chip, ClayButton, Divider, Field, IconButton, Row, Text } from '@/components/ui';
import { newLineKey } from '@/lib/cart';
import { formatMoney, moneyToInput, multiply, parseMoney, parseQty, type MoneyFormat } from '@/lib/money';
import type { PackInput, ProductPack } from '@/db/types';

export type PackDraft = {
  key: string;
  id?: number;
  name: string;
  factor: string;
  barcode: string;
  retail: string;
  wholesale: string;
};

const NAMES = ['Carton', 'Box', 'Dozen', 'Pack', 'Case', 'Bag', 'Outer', 'Crate'];

export function packDrafts(packs: ProductPack[], decimals: number): PackDraft[] {
  return packs.map((k) => ({
    key: `p${k.id}`,
    id: k.id,
    name: k.name,
    factor: String(k.factor),
    barcode: k.barcode ?? '',
    retail: moneyToInput(k.retailPrice, decimals),
    wholesale: moneyToInput(k.wholesalePrice, decimals),
  }));
}

export const scanTarget = (key: string) => `pack:${key}`;

/** Turns the drafts into pack inputs, or the first problem found. */
export function parsePackDrafts(drafts: PackDraft[]): { packs: PackInput[] } | { error: string } {
  const packs: PackInput[] = [];
  for (const d of drafts) {
    if (!d.name.trim() && !d.factor.trim()) continue;
    const factor = parseQty(d.factor);
    if (factor == null || factor <= 1) return { error: `${d.name.trim() || 'Pack'}: enter how many units are in it (more than 1)` };
    const retail = d.retail.trim() ? parseMoney(d.retail) : null;
    const wholesale = d.wholesale.trim() ? parseMoney(d.wholesale) : null;
    if (d.retail.trim() && (retail == null || retail < 0)) return { error: `${d.name}: check the price` };
    if (d.wholesale.trim() && (wholesale == null || wholesale < 0)) return { error: `${d.name}: check the wholesale price` };
    packs.push({ id: d.id, name: d.name.trim(), factor, barcode: d.barcode.trim() || null, retailPrice: retail, wholesalePrice: wholesale });
  }
  return { packs };
}

/**
 * Bigger units of the same product (carton of 24, box of 12). Stock stays in
 * the base unit; each pack can have its own barcode and price.
 */
export function PackEditor({
  drafts,
  onChange,
  unit,
  retail,
  wholesale,
  money,
  onGenerate,
}: {
  drafts: PackDraft[];
  onChange: (next: PackDraft[]) => void;
  unit: string;
  /** Base prices as typed, for the "factor × price" hints. */
  retail: string;
  wholesale: string;
  money: MoneyFormat;
  onGenerate: (key: string) => void;
}) {
  const patch = (key: string, p: Partial<PackDraft>) => onChange(drafts.map((d) => (d.key === key ? { ...d, ...p } : d)));
  const baseRetail = parseMoney(retail);
  const baseWholesale = parseMoney(wholesale);
  const used = new Set(drafts.map((d) => d.name.trim().toLowerCase()));

  return (
    <View style={{ gap: space.md }}>
      {drafts.map((d, i) => {
        const factor = parseQty(d.factor);
        const autoRetail = factor && baseRetail != null ? multiply(baseRetail, factor, money.decimals) : null;
        const autoWholesale = factor && baseWholesale != null && baseWholesale > 0 ? multiply(baseWholesale, factor, money.decimals) : null;
        const packRetail = d.retail.trim() ? parseMoney(d.retail) : null;
        const saving = packRetail != null && autoRetail != null && autoRetail > packRetail ? autoRetail - packRetail : 0;
        return (
          <Animated.View key={d.key} entering={enterItem(i)} exiting={FadeOutLeft.duration(160)} layout={layoutTransition} style={styles.pack}>
            <Row>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {d.name.trim() || 'New pack'}
                {factor ? ` = ${factor} ${unit}` : ''}
              </Text>
              <IconButton icon="close" size={30} accessibilityLabel={`Remove ${d.name || 'pack'}`} onPress={() => onChange(drafts.filter((x) => x.key !== d.key))} />
            </Row>
            {!d.name.trim() ? (
              <Row style={{ flexWrap: 'wrap' }} gap={6}>
                {NAMES.filter((n) => !used.has(n.toLowerCase())).map((n) => (
                  <Chip key={n} label={n} onPress={() => patch(d.key, { name: n, factor: d.factor || (n === 'Dozen' ? '12' : '') })} />
                ))}
              </Row>
            ) : null}
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1.2 }} label="Name" value={d.name} onChangeText={(t) => patch(d.key, { name: t })} placeholder="Carton" />
              <Field containerStyle={{ flex: 1 }} label={`${unit} in it`} value={d.factor} onChangeText={(t) => patch(d.key, { factor: t })} keyboardType="decimal-pad" placeholder="24" />
            </Row>
            <Field
              label="Pack barcode (optional)"
              value={d.barcode}
              onChangeText={(t) => patch(d.key, { barcode: t })}
              placeholder="Printed on the carton"
              keyboardType="number-pad"
              right={
                <Row gap={6}>
                  <IconButton
                    icon="barcode-scan"
                    size={36}
                    accessibilityLabel="Scan pack barcode"
                    onPress={() => router.push({ pathname: '/scanner', params: { mode: 'pick', target: scanTarget(d.key) } })}
                  />
                  <IconButton icon="auto-fix" size={36} accessibilityLabel="Generate in-store barcode" onPress={() => onGenerate(d.key)} />
                </Row>
              }
            />
            <Row style={{ alignItems: 'flex-start' }}>
              <Field
                containerStyle={{ flex: 1 }}
                label="Pack price"
                value={d.retail}
                onChangeText={(t) => patch(d.key, { retail: t })}
                keyboardType="decimal-pad"
                placeholder={autoRetail != null ? moneyToInput(autoRetail, money.decimals) : 'Auto'}
              />
              <Field
                containerStyle={{ flex: 1 }}
                label="Wholesale"
                value={d.wholesale}
                onChangeText={(t) => patch(d.key, { wholesale: t })}
                keyboardType="decimal-pad"
                placeholder={autoWholesale != null ? moneyToInput(autoWholesale, money.decimals) : 'Optional'}
              />
            </Row>
            <Text variant="caption" tone={saving > 0 ? 'success' : 'muted'}>
              {saving > 0
                ? `Customer saves ${formatMoney(saving, money)} compared with buying ${factor} ${unit} singly.`
                : 'Leave prices empty to charge the unit price × the number inside.'}
            </Text>
            {i < drafts.length - 1 ? <Divider /> : null}
          </Animated.View>
        );
      })}
      <ClayButton
        label={drafts.length ? 'Add another pack size' : 'Add a carton / box size'}
        icon="package-variant-closed-plus"
        variant="ghost"
        size="sm"
        onPress={() => onChange([...drafts, { key: newLineKey(), name: '', factor: '', barcode: '', retail: '', wholesale: '' }])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pack: { gap: space.sm, borderRadius: radius.md },
});

