import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeOutLeft } from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, layoutTransition, radius, shadows, space } from '@/theme';
import {
  Backdrop,
  Chip,
  Clay,
  ClayButton,
  ClaySwitch,
  Divider,
  EmptyState,
  Field,
  Header,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Segmented,
  Stepper,
  Text,
  useToast,
} from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { assignInternalBarcode, getProduct, listProducts, lookupCode } from '@/db/products';
import { toCartProduct, type Product, type ProductPack } from '@/db/types';
import { useSettings } from '@/state/settings';
import { registerCollector } from '@/state/scanBus';
import { takeQueuedLabels } from '@/state/labelQueue';
import { scanFeedback, successFeedback, warningFeedback } from '@/state/feedback';
import { LABEL_LAYOUTS, labelCount, labelLayout, labelsHtml, sheetCount, type LabelItem } from '@/lib/labels';
import { newLineKey, priceFor } from '@/lib/cart';
import { cleanScan } from '@/lib/barcode';
import { formatMoney, formatQty } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';
import { t, tn } from '@/i18n';

type PriceMode = 'retail' | 'wholesale' | 'none';

type Row_ = LabelItem & { product: Product };

function makeRow(product: Product, pack: ProductPack | null, copies: number, extra: string | null = null): Row_ {
  return {
    key: newLineKey(),
    productId: product.id,
    packId: pack?.id ?? null,
    name: product.name,
    unitText: pack ? t('{name} of {qty}', { name: pack.name, qty: formatQty(pack.factor) }) : null,
    code: pack ? pack.barcode : product.barcode,
    price: null,
    extra,
    copies,
    product,
  };
}

/** Price stickers and barcode labels on A4 sticker sheets or a label printer roll. */
function LabelsInner() {
  const db = useDb();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { settings, update, money, business } = useSettings();
  const [rows, setRows] = useState<Row_[]>([]);
  const [search, setSearch] = useState('');
  const [priceMode, setPriceMode] = useState<PriceMode>(settings.labelShowPrice ? 'retail' : 'none');
  const [skip, setSkip] = useState(0);
  const [busy, setBusy] = useState<'print' | 'share' | 'codes' | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const { data: results } = useQuery(
    (d) => (search.trim() ? listProducts(d, { search, limit: 6 }) : Promise.resolve([] as Product[])),
    [search],
    ['products'],
  );

  const add = useCallback((product: Product, pack: ProductPack | null, copies = 1, extra: string | null = null) => {
    setRows((rs) => {
      const i = rs.findIndex((r) => r.productId === product.id && r.packId === (pack?.id ?? null) && r.extra === extra);
      if (i >= 0) return rs.map((r, j) => (j === i ? { ...r, copies: r.copies + copies } : r));
      return [...rs, makeRow(product, pack, copies, extra)];
    });
  }, []);

  // Items sent from a purchase or a product screen.
  useFocusEffect(
    useCallback(() => {
      const queued = takeQueuedLabels();
      if (!queued.length) return;
      (async () => {
        for (const q of queued) {
          const p = await getProduct(db, q.productId);
          if (!p) continue;
          add(p, q.packId != null ? (p.packs.find((k) => k.id === q.packId) ?? null) : null, q.copies, q.extra ?? null);
        }
      })();
    }, [db, add]),
  );

  // Camera scans while the scanner is open on top.
  useEffect(
    () =>
      registerCollector('labels', async (raw) => {
        const hit = await lookupCode(db, cleanScan(raw));
        if (!hit) return null;
        add(hit.product, hit.pack);
        const r = rowsRef.current.find((x) => x.productId === hit.product.id && x.packId === (hit.pack?.id ?? null));
        return { title: hit.product.name, detail: `${tn('{count} label', '{count} labels', (r?.copies ?? 0) + 1)}${hit.pack ? ` · ${hit.pack.name}` : ''}` };
      }),
    [db, add],
  );

  const submitSearch = async (text: string) => {
    const hit = await lookupCode(db, cleanScan(text));
    if (hit) {
      scanFeedback();
      add(hit.product, hit.pack);
      setSearch('');
    } else if (results && results.length === 1) {
      add(results[0], null);
      setSearch('');
    } else warningFeedback();
  };

  const patch = (key: string, p: Partial<Row_>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const switchPack = (row: Row_, pack: ProductPack | null) =>
    patch(row.key, {
      packId: pack?.id ?? null,
      unitText: pack ? t('{name} of {qty}', { name: pack.name, qty: formatQty(pack.factor) }) : null,
      code: pack ? pack.barcode : row.product.barcode,
    });

  // Prices are worked out when printing, so a change of price mode applies to all rows.
  const items: LabelItem[] = useMemo(
    () =>
      rows.map((r) => {
        const cp = toCartProduct(r.product, r.packId);
        return { ...r, price: priceMode === 'none' ? null : priceFor(cp, priceMode, 1).price };
      }),
    [rows, priceMode],
  );
  const missing = rows.filter((r) => !r.code);
  const layout = labelLayout(settings.labelLayout);
  const total = labelCount(items);
  const sheets = sheetCount(items, layout.id, skip);

  const giveCodes = async () => {
    setBusy('codes');
    try {
      const assigned = new Map<string, string>();
      for (const r of missing) {
        const k = `${r.productId}:${r.packId ?? ''}`;
        if (!assigned.has(k)) assigned.set(k, await assignInternalBarcode(db, r.productId, r.packId));
      }
      setRows((rs) => rs.map((r) => (r.code ? r : { ...r, code: assigned.get(`${r.productId}:${r.packId ?? ''}`) ?? null })));
      successFeedback();
      toast.show(tn('{count} in-store barcode created', '{count} in-store barcodes created', assigned.size));
    } catch (e) {
      toast.show(e instanceof Error ? t(e.message) : t('Could not create barcodes'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const html = () =>
    labelsHtml(items, {
      layoutId: layout.id,
      skip,
      showName: settings.labelShowName,
      showPrice: priceMode !== 'none',
      businessName: settings.labelShowBusiness ? business.name : '',
      money,
    });

  const print = async () => {
    if (!total) return;
    setBusy('print');
    try {
      await Print.printAsync({ html: html(), width: layout.pageW * 2.8346, height: layout.pageH * 2.8346 });
    } catch {
      // Closing the print dialog lands here on some devices; nothing to report.
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    if (!total) return;
    setBusy('share');
    try {
      const { uri } = await Print.printToFileAsync({ html: html(), width: layout.pageW * 2.8346, height: layout.pageH * 2.8346 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t('Labels') });
      }
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 130 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title={t('Labels')} subtitle={t('Barcode and price stickers')} back />

        <Animated.View entering={enterItem(0)} style={{ gap: space.sm }}>
          <Field
            value={search}
            onChangeText={setSearch}
            placeholder={t('Search a product or scan')}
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
                  onPress={() => router.push({ pathname: '/scanner', params: { mode: 'collect', target: 'labels' } })}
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
                    add(p, null);
                    setSearch('');
                  }}
                  pressedScale={0.98}
                  accessibilityLabel={t('Add labels for {name}', { name: p.name })}
                >
                  {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                  <Row style={styles.result}>
                    <Icon name="plus-circle-outline" color={colors.primary} />
                    <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                      {p.name}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {p.barcode ?? t('no barcode')}
                    </Text>
                  </Row>
                </PressableScale>
              ))}
            </Clay>
          ) : null}
        </Animated.View>

        {rows.length === 0 ? (
          <Clay rounded="xl">
            <EmptyState
              icon="tag-multiple-outline"
              title={t('No labels yet')}
              message={t('Search or scan products. From a purchase, tap “Print labels” to fill this list with what came in.')}
            />
          </Clay>
        ) : (
          <Clay rounded="xl" style={{ gap: space.sm }}>
            {rows.map((r, i) => (
              <Animated.View key={r.key} entering={enterItem(i)} exiting={FadeOutLeft.duration(160)} layout={layoutTransition} style={{ gap: 6 }}>
                {i > 0 ? <Divider /> : null}
                <Row>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong" numberOfLines={2}>
                      {r.name}
                    </Text>
                    <Text variant="caption" tone={r.code ? 'muted' : 'warning'} numberOfLines={1}>
                      {[r.unitText, r.code ?? t('No barcode'), r.extra, items[i]?.price != null ? formatMoney(items[i].price as number, money) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <Stepper value={r.copies} min={0} compact onChange={(v) => (v <= 0 ? setRows((rs) => rs.filter((x) => x.key !== r.key)) : patch(r.key, { copies: v }))} />
                </Row>
                {r.product.packs.length > 0 ? (
                  <Row style={{ flexWrap: 'wrap' }} gap={6}>
                    {[null, ...r.product.packs].map((k) => (
                      <Chip
                        key={k?.id ?? 'base'}
                        label={k ? `${k.name} (${formatQty(k.factor)})` : r.product.unit}
                        icon={k ? 'package-variant-closed' : 'cube-outline'}
                        selected={r.packId === (k?.id ?? null)}
                        onPress={() => switchPack(r, k)}
                      />
                    ))}
                  </Row>
                ) : null}
              </Animated.View>
            ))}
          </Clay>
        )}

        {missing.length > 0 ? (
          <Animated.View entering={enterUp()}>
            <Clay rounded="lg" color="rgba(230, 160, 40, 0.14)" style={{ gap: space.sm }}>
              <Text variant="bodyStrong">
                {tn('{count} item has no barcode', '{count} items have no barcode', missing.length)}
              </Text>
              <Text variant="caption" tone="muted">
                {t('Give them in-store barcodes (EAN-13 starting with 200). They are saved on the products, so scanning the printed labels works straight away.')}
              </Text>
              <ClayButton label={t('Create in-store barcodes')} icon="auto-fix" variant="neutral" size="sm" onPress={giveCodes} loading={busy === 'codes'} />
            </Clay>
          </Animated.View>
        ) : null}

        <Animated.View entering={enterItem(2)}>
          <Clay rounded="xl" style={{ gap: space.md }}>
            <Text variant="subheading">{t('Paper')}</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              {LABEL_LAYOUTS.map((l) => (
                <Chip
                  key={l.id}
                  label={`${t(l.title)} · ${t(l.hint)}`}
                  icon={l.kind === 'roll' ? 'printer-pos-outline' : 'file-outline'}
                  selected={layout.id === l.id}
                  onPress={() => update({ labelLayout: l.id })}
                />
              ))}
            </Row>
            {layout.kind === 'sheet' ? (
              <Row>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{t('Start at label')}</Text>
                  <Text variant="caption" tone="muted">
                    {t('Skip stickers already used on a part-used sheet.')}
                  </Text>
                </View>
                <Stepper value={skip + 1} min={1} onChange={(v) => setSkip(Math.min(layout.cols * layout.rows - 1, Math.max(0, v - 1)))} />
              </Row>
            ) : null}
            <Divider />
            <Text variant="label" tone="soft">
              {t('Price on the label')}
            </Text>
            <Segmented<PriceMode>
              options={[
                { value: 'retail', label: t('Retail') },
                { value: 'wholesale', label: t('Wholesale') },
                { value: 'none', label: t('No price') },
              ]}
              value={priceMode}
              onChange={(v) => {
                setPriceMode(v);
                update({ labelShowPrice: v !== 'none' });
              }}
            />
            <Row>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {t('Product name')}
              </Text>
              <ClaySwitch value={settings.labelShowName} onChange={(v) => update({ labelShowName: v })} accessibilityLabel={t('Show product name')} />
            </Row>
            <Row>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {t('Shop name')}{' '}{business.name ? `(${business.name})` : ''}
              </Text>
              <ClaySwitch value={settings.labelShowBusiness} onChange={(v) => update({ labelShowBusiness: v })} accessibilityLabel={t('Show shop name')} />
            </Row>
          </Clay>
        </Animated.View>
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <Text variant="caption" tone="muted" align="center">
          {total ? `${tn('{count} label', '{count} labels', total)} · ${layout.kind === 'roll' ? t('on the roll') : tn('{count} sheet', '{count} sheets', sheets)}` : t('Add products to print')}
        </Text>
        <Row>
          <ClayButton label={t('Share PDF')} icon="share-variant-outline" variant="neutral" onPress={share} loading={busy === 'share'} disabled={!total} />
          <ClayButton label={t('Print')} icon="printer-outline" onPress={print} loading={busy === 'print'} disabled={!total} style={{ flex: 1 }} full />
        </Row>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  result: { paddingHorizontal: space.md, paddingVertical: space.md },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});

export default function Labels() {
  return (
    <Guard perm="labels" title={t('Labels')}>
      <LabelsInner />
    </Guard>
  );
}
