import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import {
  Badge,
  Chip,
  ChipRow,
  Clay,
  ClayButton,
  Divider,
  EmptyState,
  Field,
  Header,
  IconButton,
  Page,
  PressableScale,
  Row,
  Sheet,
  Text,
  useToast,
  useConfirm,
} from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { addCounted, applyCount, discardCount, getCount, removeCounted, setCounted } from '@/db/counts';
import { listProducts, lookupCode } from '@/db/products';
import type { Product, StockCountLine } from '@/db/types';
import { useSettings } from '@/state/settings';
import { registerCollector } from '@/state/scanBus';
import { errorFeedback, scanFeedback, successFeedback, warningFeedback } from '@/state/feedback';
import { cleanScan } from '@/lib/barcode';
import { formatDateTime } from '@/lib/dates';
import { formatMoney, formatQty, parseQty, roundQty } from '@/lib/money';
import { formatPackQty } from '@/lib/packs';
import { countSummary, lineVariance } from '@/lib/stockCount';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

type Filter = 'all' | 'todo' | 'diff';

/** One count session: scan or type quantities, see the differences, apply. */
function CountScreenInner() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const countId = Number(id);
  const db = useDb();
  const confirm = useConfirm();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { money, locale, settings } = useSettings();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<StockCountLine | null>(null);
  const [applying, setApplying] = useState(false);

  const { data: count } = useQuery((d) => getCount(d, countId), [countId], ['counts', 'stock', 'products']);
  const { data: results } = useQuery(
    (d) => (search.trim() ? listProducts(d, { search, limit: 6 }) : Promise.resolve([] as Product[])),
    [search],
    ['products'],
  );
  const open = count?.status === 'open';
  const summary = useMemo(() => countSummary(count?.lines ?? []), [count]);

  /** A scanned or typed code: one piece, or a whole carton when it's the carton's code. */
  const countCode = useCallback(
    async (raw: string) => {
      const code = cleanScan(raw);
      const hit = code ? await lookupCode(db, code) : null;
      if (!hit) return null;
      const add = hit.pack?.factor ?? 1;
      const total = await addCounted(db, countId, hit.product.id, add);
      return {
        title: hit.product.name,
        detail: t('{added} · counted {qty} {unit}', { added: hit.pack ? `+1 ${hit.pack.name} (${formatQty(add)})` : `+1 ${hit.product.unit}`, qty: formatQty(total), unit: hit.product.unit }),
      };
    },
    [db, countId],
  );

  // The camera scanner sends codes here while it is open on top of this screen.
  useEffect(() => (open ? registerCollector('count', countCode) : undefined), [open, countCode]);

  const submitSearch = async (text: string) => {
    if (!text.trim()) return;
    const got = await countCode(text);
    if (got) {
      scanFeedback();
      toast.show(`${got.title}: ${got.detail}`, 'success', 'barcode-scan');
      setSearch('');
    } else if (results && results.length === 1) {
      setEditing(lineFor(results[0]));
      setSearch('');
    } else {
      warningFeedback();
    }
  };

  const lineFor = (p: Product): StockCountLine =>
    count?.lines.find((l) => l.productId === p.id) ?? {
      productId: p.id,
      name: p.name,
      unit: p.unit,
      barcode: p.barcode,
      counted: null,
      expected: p.stockQty,
      costPrice: p.costPrice,
      packs: p.packs.map((k) => ({ name: k.name, factor: k.factor })),
    };

  const apply = async () => {
    if (!count) return;
    if (summary.counted === 0) {
      errorFeedback();
      toast.show(t('Count at least one product first'), 'warning');
      return;
    }
    const changes = summary.short + summary.over;
    const ok = await confirm({
      title: t('Apply this count?'),
      message:
        changes === 0
          ? t('All {counted} counted products match the record. The count will be closed.', { counted: summary.counted })
          : t('Stock is set to what you counted. Products you did not count stay as they are. This can’t be undone.'),
      details:
        changes === 0
          ? undefined
          : [
              t('{short} short, {over} extra', { short: summary.short, over: summary.over }),
              t('Difference at cost: {money}', { money: formatMoney(summary.varianceValue, money) }),
            ],
      confirmLabel: t('Apply'),
      cancelLabel: t('Not yet'),
      tone: 'success',
      icon: 'clipboard-check-outline',
    });
    if (!ok) return;
    setApplying(true);
    try {
      const r = await applyCount(db, countId);
      successFeedback();
      toast.show(r.changed ? t('Stock corrected for {changed} products', { changed: r.changed }) : t('Count closed, no differences'));
    } catch (e) {
      toast.show(e instanceof Error ? t(e.message) : t('Could not apply'), 'danger');
    } finally {
      setApplying(false);
    }
  };

  const discard = async () => {
    const ok = await confirm({
      title: t('Discard this count?'),
      message: t('What you counted is thrown away. Nothing in stock changes.'),
      confirmLabel: t('Discard'),
      cancelLabel: t('Keep'),
      tone: 'danger',
      icon: 'trash-can-outline',
    });
    if (!ok) return;
    await discardCount(db, countId);
    router.back();
  };

  const lines = (count?.lines ?? []).filter((l) => {
    if (filter === 'todo') return l.counted == null;
    if (filter === 'diff') return (lineVariance(l) ?? 0) !== 0;
    return true;
  });
  const todo = (count?.lines ?? []).filter((l) => l.counted == null).length;

  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header
          title={count ? (count.categoryName ?? t('All products')) : t('Count')}
          subtitle={count ? `${count.number} · ${formatDateTime(count.appliedAt ?? count.createdAt, locale)}` : ' '}
          back
          right={open ? <IconButton icon="trash-can-outline" color={colors.danger} accessibilityLabel={t('Discard count')} onPress={discard} /> : null}
        />
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <Row>
            <Stat label={t('Counted')} value={String(summary.counted)} />
            <Stat label={t('Match')} value={String(summary.matched)} color={colors.success} />
            <Stat label={t('Short')} value={String(summary.short)} color={summary.short ? colors.danger : undefined} />
            <Stat label={t('Extra')} value={String(summary.over)} color={summary.over ? colors.teal : undefined} />
          </Row>
          <Divider />
          <Row style={{ justifyContent: 'space-between' }}>
            <Text variant="body" tone="soft">
              {open ? t('Difference at cost') : t('Corrected at cost')}
            </Text>
            <Text variant="amount" color={summary.varianceValue < 0 ? colors.danger : summary.varianceValue > 0 ? colors.success : colors.ink}>
              {summary.varianceValue > 0 ? '+' : ''}
              {formatMoney(summary.varianceValue, money)}
            </Text>
          </Row>
          {!open && count ? <Badge label={count.status === 'applied' ? t('Applied to stock') : t('Discarded')} tone={count.status === 'applied' ? 'success' : 'neutral'} /> : null}
        </Clay>
        {open ? (
          <>
            <Field
              value={search}
              onChangeText={setSearch}
              placeholder={settings.useBarcodes ? t('Scan, or search a product to count') : t('Search a product to count')}
              icon="magnify"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={(e) => submitSearch(e.nativeEvent.text)}
              right={
                settings.useBarcodes ? (
                  <IconButton
                    icon="barcode-scan"
                    size={36}
                    accessibilityLabel={t('Scan with camera')}
                    onPress={() => router.push({ pathname: '/scanner', params: { mode: 'collect', target: 'count' } })}
                  />
                ) : undefined
              }
            />
            {results && results.length > 0 ? (
              <Clay rounded="lg" padded={false} style={{ overflow: 'hidden' }}>
                {results.map((p, i) => (
                  <PressableScale
                    key={p.id}
                    onPress={() => {
                      setEditing(lineFor(p));
                      setSearch('');
                    }}
                    pressedScale={0.98}
                    accessibilityLabel={t('Count {name}', { name: p.name })}
                  >
                    {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                    <Row style={styles.result}>
                      <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {t('on record {qty} {unit}', { qty: formatQty(p.stockQty), unit: p.unit })}
                      </Text>
                    </Row>
                  </PressableScale>
                ))}
              </Clay>
            ) : null}
          </>
        ) : null}
      </View>
      <ChipRow>
        <Chip label={t('All')} selected={filter === 'all'} onPress={() => setFilter('all')} />
        {todo > 0 ? <Chip label={t('Not counted ({todo})', { todo })} selected={filter === 'todo'} onPress={() => setFilter('todo')} color={colors.warning} /> : null}
        <Chip label={t('Differences')} selected={filter === 'diff'} onPress={() => setFilter('diff')} color={colors.danger} />
      </ChipRow>
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={lines}
        keyExtractor={(l) => String(l.productId)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: insets.bottom + 110 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => {
          const v = lineVariance(item);
          return (
            <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg }}>
              <PressableScale pressedScale={0.98} disabled={!open} onPress={() => setEditing(item)} accessibilityLabel={`${item.name}`}>
                <Row style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {open ? t('On record') : t('Was')} {formatQty(item.expected)} {item.unit}
                      {item.counted != null ? t(' · counted {packQty}', { packQty: formatPackQty(item.counted, item.unit, item.packs, formatQty) }) : ''}
                    </Text>
                  </View>
                  {v == null ? (
                    <Badge label={t('Not counted')} tone="warning" />
                  ) : v === 0 ? (
                    <Badge label={t('Match')} tone="success" icon="check" />
                  ) : (
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text variant="bodyStrong" color={v < 0 ? colors.danger : colors.teal}>
                        {v > 0 ? '+' : ''}
                        {formatQty(v)} {item.unit}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {formatMoney(Math.round(v * item.costPrice), money)}
                      </Text>
                    </View>
                  )}
                </Row>
              </PressableScale>
            </Animated.View>
          );
        }}
        ListEmptyComponent={
          count ? (
            <EmptyState
              icon={settings.useBarcodes ? 'barcode-scan' : 'magnify'}
              title={filter === 'all' ? (settings.useBarcodes ? t('Start scanning') : t('Start counting')) : t('Nothing here')}
              message={
                filter === 'all'
                  ? settings.useBarcodes
                    ? t('Each scan adds one. A carton’s barcode adds the whole carton. Tap a product to type the quantity.')
                    : t('Search a product above, then type how many you counted.')
                  : undefined
              }
            />
          ) : null
        }
      />
      {open ? (
        <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
          <ClayButton
            label={summary.counted ? t('Apply count · {counted} items', { counted: summary.counted }) : t('Apply count')}
            icon="check-all"
            size="lg"
            variant="success"
            onPress={apply}
            loading={applying}
            full
          />
        </View>
      ) : null}
      <CountSheet line={editing} countId={countId} onClose={() => setEditing(null)} />
    </Page>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text variant="heading" color={color}>
        {value}
      </Text>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}

/** Type a counted quantity, by the carton and loose pieces when the product has packs. */
function CountSheet({ line, countId, onClose }: { line: StockCountLine | null; countId: number; onClose: () => void }) {
  const db = useDb();
  const [packQty, setPackQty] = useState<string[]>([]);
  const [loose, setLoose] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!line) return;
    setPackQty(line.packs.map(() => ''));
    setLoose(line.counted != null ? String(line.counted) : '');
    setError(null);
  }, [line]);

  if (!line) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const total = (() => {
    let k = 0;
    for (let i = 0; i < line.packs.length; i++) {
      const n = packQty[i]?.trim() ? parseQty(packQty[i]) : 0;
      if (n == null || n < 0) return null;
      k += n * line.packs[i].factor;
    }
    const l = loose.trim() ? parseQty(loose) : 0;
    if (l == null || l < 0) return null;
    return roundQty(k + l);
  })();

  const save = async () => {
    if (total == null) return setError(t('Enter whole numbers, 0 or more'));
    try {
      await setCounted(db, countId, line.productId, total);
      successFeedback();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
    }
  };

  const clear = async () => {
    await removeCounted(db, countId, line.productId);
    onClose();
  };

  return (
    <Sheet
      visible={!!line}
      onClose={onClose}
      title={line.name}
      subtitle={t('On record: {qty} {unit}', { qty: formatQty(line.expected), unit: line.unit })}
      footer={
        <Row>
          {line.counted != null ? <ClayButton label={t('Not counted')} variant="neutral" icon="undo" onPress={clear} /> : null}
          <ClayButton label={total != null ? t('Counted {qty} {unit}', { qty: formatQty(total), unit: line.unit }) : t('Save')} icon="check" onPress={save} style={{ flex: 1 }} full />
        </Row>
      }
    >
      {line.packs.length > 0 ? (
        <Row style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {line.packs.map((k, i) => (
            <Field
              key={k.name}
              containerStyle={{ flex: 1, minWidth: 110 }}
              label={`${k.name}s (${formatQty(k.factor)})`}
              value={packQty[i] ?? ''}
              onChangeText={(text) => setPackQty((q) => q.map((x, j) => (j === i ? text : x)))}
              keyboardType="decimal-pad"
              placeholder="0"
            />
          ))}
        </Row>
      ) : null}
      <Field
        label={line.packs.length ? t('Loose {unit}', { unit: line.unit }) : t('Counted ({unit})', { unit: line.unit })}
        value={loose}
        onChangeText={(text) => {
          setLoose(text);
          setError(null);
        }}
        keyboardType="decimal-pad"
        placeholder="0"
        autoFocus={line.packs.length === 0}
        selectTextOnFocus
      />
      {total != null ? (
        <Text variant="label" tone={total - line.expected < 0 ? 'danger' : total - line.expected > 0 ? 'success' : 'muted'}>
          {total === line.expected
            ? t('Matches the record')
            : t('{diff} {unit} against the record', { diff: `${total - line.expected > 0 ? '+' : ''}${formatQty(roundQty(total - line.expected))}`, unit: line.unit })}
        </Text>
      ) : null}
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, boxShadow: shadows.soft },
  result: { paddingHorizontal: space.md, paddingVertical: space.md },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});

export default function CountScreen() {
  return (
    <Guard perm="counts" title={t('Stock count')}>
      <CountScreenInner />
    </Guard>
  );
}
