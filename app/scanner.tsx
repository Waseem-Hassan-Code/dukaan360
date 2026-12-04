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
import { findByCode } from '@/db/products';
import { toCartProduct, type Product } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { deliverScan } from '@/state/scanBus';
import { scanFeedback, warningFeedback } from '@/state/feedback';
import { cleanScan } from '@/lib/barcode';
import { formatMoney, formatQty } from '@/lib/money';
import { priceFor } from '@/lib/cart';

type Mode = 'sell' | 'pick' | 'find';
type Result = { code: string; product: Product | null; at: number };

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
        const product = await findByCode(db, code);
        if (!product) {
          warningFeedback();
          setResult({ code, product: null, at: now });
          return;
        }
        scanFeedback();
        if (mode === 'find') {
          router.replace({ pathname: '/product/[id]', params: { id: String(product.id) } });
          return;
        }
        cart.add(toCartProduct(product));
        setResult({ code, product, at: now });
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
            Camera access needed
          </Text>
          <Text variant="body" tone="muted" align="center">
            Dukaan360 uses the camera only to read barcodes. Nothing is recorded or uploaded.
          </Text>
          {permission.canAskAgain ? (
            <ClayButton label="Allow camera" icon="camera" onPress={requestPermission} full />
          ) : (
            <ClayButton label="Open settings" icon="cog-outline" onPress={() => Linking.openSettings()} full />
          )}
          <ClayButton label="Not now" variant="ghost" onPress={() => router.back()} />
        </Clay>
      </Screen>
    );
  }

  const inCartQty = (id: number) => cart.cart.lines.filter((l) => l.product.id === id).reduce((a, l) => a + l.qty, 0);
  const title = mode === 'sell' ? 'Scan to sell' : mode === 'pick' ? 'Scan product barcode' : 'Find a product';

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
          Hold the barcode inside the frame
        </Text>
      </View>

      <Row style={[styles.topBar, { paddingTop: insets.top + space.sm }]}>
        <IconButton icon="close" accessibilityLabel="Close scanner" onPress={() => router.back()} />
        <Text variant="subheading" color={colors.white} style={{ flex: 1 }} align="center">
          {title}
        </Text>
        <IconButton
          icon={torch ? 'flashlight' : 'flashlight-off'}
          accessibilityLabel={torch ? 'Turn torch off' : 'Turn torch on'}
          tint={torch ? colors.warning : undefined}
          onPress={() => setTorch((t) => !t)}
        />
      </Row>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
        {result ? (
          <Animated.View key={result.at} entering={FadeInDown.springify().damping(SPRING.snappy.damping)} exiting={FadeOutDown.duration(150)}>
            <Clay rounded="xl" style={{ gap: space.md }}>
              {result.product ? (
                <Row>
                  <IconBlob name="check" color={colors.success} soft={colors.successSoft} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {result.product.name}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatMoney(priceFor(toCartProduct(result.product), cart.cart.kind, inCartQty(result.product.id)).price, money)} ·{' '}
                      {formatQty(inCartQty(result.product.id))} in cart
                    </Text>
                  </View>
                </Row>
              ) : (
                <>
                  <Row>
                    <IconBlob name="help" color={colors.warning} soft={colors.warningSoft} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">Unknown code</Text>
                      <Text variant="caption" tone="muted">
                        {result.code}
                      </Text>
                    </View>
                  </Row>
                  <ClayButton
                    label="Add as new product"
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
        {mode === 'sell' ? (
          <Row>
            <View style={styles.summary}>
              <Icon name="cart-outline" color={colors.ink} />
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {formatQty(cart.totals.itemCount)} items
              </Text>
              <Text variant="amount">{formatMoney(cart.totals.total, money)}</Text>
            </View>
            <ClayButton label="Done" icon="check" onPress={() => router.back()} />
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
