import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, EASING, radius, shadows, space, SPRING } from '@/theme';
import { Clay, ClayButton, Icon, IconBlob, IconButton, Row, Screen, Text } from '@/components/ui';
import { useDb } from '@/db/hooks';
import { lookupCode } from '@/db/products';
import { toCartProduct, type Product, type ProductPack } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { deliverScan, getCollector, type CollectResult } from '@/state/scanBus';
import { scanFeedback, warningFeedback } from '@/state/feedback';
import { cleanScan } from '@/lib/barcode';
import { formatMoney, formatQty } from '@/lib/money';
import { priceFor } from '@/lib/cart';
import { t } from '@/i18n';

type Mode = 'sell' | 'pick' | 'find' | 'collect';
type Result = { code: string; product: Product | null; pack?: ProductPack | null; collected?: CollectResult; at: number };

const REPEAT_MS = 1500;

export default function Scanner() {
  const params = useLocalSearchParams<{ mode?: Mode; target?: string }>();
  const mode: Mode = params.mode ?? 'sell';
  const db = useDb();
  const cart = useCart();
  const { money } = useSettings();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const busy = useRef(false);

  const win = Math.min(width - 64, 340);
  const winH = Math.round(win * 0.62);
  const top = Math.max(insets.top + 90, (height - winH) / 2 - 60);
  const left = (width - win) / 2;

  // Laser sweep inside the window.
  const reduced = useReducedMotion();
  const laser = useSharedValue(0);
  const flash = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    laser.value = withRepeat(
      withSequence(withTiming(1, { duration: 1400, easing: EASING.standard }), withTiming(0, { duration: 1400, easing: EASING.standard })),
      -1,
    );
  }, [reduced, laser]);
  const laserStyle = useAnimatedStyle(() => ({ transform: [{ translateY: laser.value * (winH - 4) }] }));
  const frameStyle = useAnimatedStyle(() => ({
    borderColor: flash.value > 0.5 ? colors.success : 'rgba(255,255,255,0.9)',
    transform: [{ scale: 1 + flash.value * 0.04 }],
  }));

  const onScanned = useCallback(
    async (e: BarcodeScanningResult) => {
      const code = cleanScan(e.data ?? '');
      if (!code || busy.current) return;
      const now = Date.now();
      if (last.current.code === code && now - last.current.at < REPEAT_MS) return;
      last.current = { code, at: now };
      busy.current = true;
      try {
        flash.value = withSequence(withTiming(1, { duration: 90 }), withSpring(0, SPRING.snappy));
        if (mode === 'pick') {
          scanFeedback();
          deliverScan(params.target ?? 'product', code);
          router.back();
          return;
        }
        if (mode === 'collect') {
          const collector = getCollector(params.target ?? '');
          const got = collector ? await collector(code) : null;
          if (got) scanFeedback();
          else warningFeedback();
          setResult({ code, product: null, collected: got, at: now });
          return;
        }
        const hit = await lookupCode(db, code);
        if (!hit) {
          warningFeedback();
          setResult({ code, product: null, at: now });
          return;
        }
        const { product, pack } = hit;
        scanFeedback();
        if (mode === 'find') {
          router.replace({ pathname: '/product/[id]', params: { id: String(product.id) } });
          return;
        }
        // A carton's barcode adds a carton.
        cart.add(toCartProduct(product, pack?.id ?? null));
        setResult({ code, product, pack, at: now });
      } finally {
        busy.current = false;
      }
    },
    [mode, params.target, db, cart, flash],
  );

  if (!permission) return <Screen>{null}</Screen>;

  if (!permission.granted) {
    return (
      <Screen style={{ justifyContent: 'center', padding: space.xl }}>
        <Clay rounded="xl" style={{ gap: space.lg, alignItems: 'center', padding: space.xxl }}>
          <IconBlob name="camera-outline" size={72} />
          <Text variant="heading" align="center">
            {t('Camera access needed')}
          </Text>
          <Text variant="body" tone="muted" align="center">
            {t('Dukaan360 uses the camera only to read barcodes. Nothing is recorded or uploaded.')}
          </Text>
          {permission.canAskAgain ? (
            <ClayButton label={t('Allow camera')} icon="camera" onPress={requestPermission} full />
          ) : (
            <ClayButton label={t('Open settings')} icon="cog-outline" onPress={() => Linking.openSettings()} full />
          )}
          <ClayButton label={t('Not now')} variant="ghost" onPress={() => router.back()} />
        </Clay>
      </Screen>
    );
  }

  const inCartQty = (id: number, packId: number | null = null) =>
    cart.cart.lines.filter((l) => l.product.id === id && (l.product.packId ?? null) === packId).reduce((a, l) => a + l.qty, 0);
  const title =
    mode === 'sell'
      ? t('Scan to sell')
      : mode === 'pick'
        ? t('Scan product barcode')
        : mode === 'collect'
          ? params.target === 'labels'
            ? t('Scan to add labels')
            : t('Scan to count')
          : t('Find a product');

  return (
    <View style={styles.root}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{
          barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr', 'datamatrix'],
        }}
        onBarcodeScanned={onScanned}
      />

      {/* Dimmed surround with a clear window */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.dim, { top: 0, left: 0, right: 0, height: top }]} />
        <View style={[styles.dim, { top: top + winH, left: 0, right: 0, bottom: 0 }]} />
        <View style={[styles.dim, { top, left: 0, width: left, height: winH }]} />
        <View style={[styles.dim, { top, right: 0, width: left, height: winH }]} />
        <Animated.View style={[styles.frame, { top: top - 3, left: left - 3, width: win + 6, height: winH + 6 }, frameStyle]} />
        <View style={{ position: 'absolute', top, left, width: win, height: winH, overflow: 'hidden' }}>
          <Animated.View style={[styles.laser, laserStyle]} />
        </View>
        <Text variant="label" color="rgba(255,255,255,0.9)" align="center" style={{ position: 'absolute', top: top + winH + space.lg, left: 0, right: 0 }}>
          {t('Hold the barcode inside the frame')}
        </Text>
      </View>

      <Row style={[styles.topBar, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="close" accessibilityLabel={t('Close scanner')} onPress={() => router.back()} />
        <Text variant="subheading" color={colors.white} style={{ flex: 1 }} align="center">
          {title}
        </Text>
        <IconButton
          icon={torch ? 'flashlight' : 'flashlight-off'}
          accessibilityLabel={torch ? t('Turn torch off') : t('Turn torch on')}
          tint={torch ? colors.warning : undefined}
          onPress={() => setTorch((value) => !value)}
        />
      </Row>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
        {result ? (
          <Animated.View key={result.at} entering={FadeInDown.springify().damping(SPRING.snappy.damping)} exiting={FadeOutDown.duration(150)}>
            <Clay rounded="xl" style={{ gap: space.md }}>
              {mode === 'collect' ? (
                <Row>
                  <IconBlob
                    name={result.collected ? 'check' : 'help'}
                    color={result.collected ? colors.success : colors.warning}
                    soft={result.collected ? colors.successSoft : colors.warningSoft}
                    size={44}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {result.collected?.title ?? t('Unknown code')}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={2}>
                      {result.collected?.detail ?? result.code}
                    </Text>
                  </View>
                </Row>
              ) : result.product ? (
                <Row>
                  <IconBlob name="check" color={colors.success} soft={colors.successSoft} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {result.product.name}
                      {result.pack ? t(' · {name} of {qty}', { name: result.pack.name, qty: formatQty(result.pack.factor) }) : ''}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t('{money} · {qty} {unit} in cart', { money: formatMoney(
                        priceFor(
                          toCartProduct(result.product, result.pack?.id ?? null),
                          cart.cart.kind,
                          Math.max(1, inCartQty(result.product.id, result.pack?.id ?? null)),
                        ).price,
                        money,
                      ), qty: formatQty(inCartQty(result.product.id, result.pack?.id ?? null)), unit: result.pack ? result.pack.name : result.product.unit })}
                    </Text>
                  </View>
                </Row>
              ) : (
                <>
                  <Row>
                    <IconBlob name="help" color={colors.warning} soft={colors.warningSoft} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{t('Unknown code')}</Text>
                      <Text variant="caption" tone="muted">
                        {result.code}
                      </Text>
                    </View>
                  </Row>
                  <ClayButton
                    label={t('Add as new product')}
                    icon="plus"
                    variant="neutral"
                    onPress={() => router.replace({ pathname: '/product/[id]', params: { id: 'new', barcode: result.code } })}
                    full
                  />
                </>
              )}
            </Clay>
          </Animated.View>
        ) : null}
        {mode === 'collect' ? <ClayButton label={t('Done')} icon="check" onPress={() => router.back()} full /> : null}
        {mode === 'sell' ? (
          <Row>
            <View style={styles.summary}>
              <Icon name="cart-outline" color={colors.ink} />
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {t('{qty} items', { qty: formatQty(cart.totals.itemCount) })}
              </Text>
              <Text variant="amount">{formatMoney(cart.totals.total, money)}</Text>
            </View>
            <ClayButton label={t('Done')} icon="check" onPress={() => router.back()} />
          </Row>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  dim: { position: 'absolute', backgroundColor: 'rgba(20, 14, 10, 0.58)' },
  frame: { position: 'absolute', borderWidth: 3, borderRadius: radius.lg },
  laser: {
    height: 3,
    marginHorizontal: 12,
    borderRadius: 2,
    backgroundColor: colors.primary,
    boxShadow: `0px 0px 12px ${colors.primary}`,
  },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: space.lg },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.lg, gap: space.md },
  summary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 52,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
});
