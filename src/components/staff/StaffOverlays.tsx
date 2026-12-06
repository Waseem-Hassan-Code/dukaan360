import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadows, space } from '@/theme';
import { Backdrop, ClayButton, Field, PressableScale, Row, Sheet, Text, useToast } from '@/components/ui';
import { useDb } from '@/db/hooks';
import { audit, changePin, checkPin, findByPin, type Staff } from '@/db/staff';
import { useStaff } from '@/state/staff';
import { useAccount } from '@/state/account';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { can, ROLE_LABELS } from '@/lib/permissions';
import { normaliseRecoveryCode, pinProblem, verifyPin } from '@/lib/pin';
import { friendlyError } from '@/lib/authErrors';
import { PinPad, type PinPadHandle } from './PinPad';
import { t, tn } from '@/i18n';

/** Coloured circle with initials. */
export function StaffAvatar({ staff, size = 56 }: { staff: Pick<Staff, 'name' | 'color'>; size?: number }) {
  const initials = staff.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: staff.color ?? colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: 'inset -2px -4px 8px rgba(0,0,0,0.18), inset 2px 3px 6px rgba(255,255,255,0.35)',
      }}
    >
      <Text variant={size >= 56 ? 'heading' : 'bodyStrong'} color="#fff">
        {initials || '?'}
      </Text>
    </View>
  );
}

/** The lock screen and the manager-approval PIN, shown above everything. */
export function StaffOverlays() {
  return (
    <>
      <LockScreen />
      <ApprovalSheet />
    </>
  );
}

function LockScreen() {
  const db = useDb();
  const { locked, staff, unlockAs } = useStaff();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const [who, setWho] = useState<Staff | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const pad = useRef<PinPadHandle>(null);

  useEffect(() => {
    if (!locked) {
      setWho(null);
      setMessage(null);
      return;
    }
    setWho(staff.length === 1 ? staff[0] : null);
  }, [locked, staff]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  if (!locked) return null;

  const submit = async (pin: string) => {
    if (!who) return;
    const r = await checkPin(db, who.id, pin);
    if (r.ok) {
      successFeedback();
      setMessage(null);
      await unlockAs(r.staff);
      return;
    }
    errorFeedback();
    pad.current?.shake();
    if (r.reason === 'locked') {
      setWait(r.waitSeconds);
      setMessage(t('Too many wrong PINs.'));
    } else setMessage(r.triesLeft <= 2 ? tn('Wrong PIN. {count} more try before a short wait.', 'Wrong PIN. {count} more tries before a short wait.', r.triesLeft) : t('Wrong PIN.'));
  };

  return (
    <Modal visible animationType="fade" onRequestClose={() => (who && staff.length > 1 ? setWho(null) : undefined)} statusBarTranslucent>
      <View style={[styles.lock, { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.lg }]}>
        <Backdrop />
        <Animated.View entering={FadeInDown.duration(300)} style={{ alignItems: 'center', gap: 4 }}>
          <Text variant="overline" tone="muted">
            {settings.businessName || t('Dukaan360')}
          </Text>
          <Text variant="title" align="center">
            {who ? t('Hi {name}', { name: who.name.split(' ')[0] }) : t('Who’s using the till?')}
          </Text>
          <Text variant="body" tone="soft" align="center">
            {who ? t('Enter your PIN') : t('Tap your name')}
          </Text>
        </Animated.View>

        {!who ? (
          <View style={styles.people}>
            {staff.map((s, i) => (
              <Animated.View key={s.id} entering={FadeInDown.delay(60 * i).duration(260)}>
                <PressableScale
                  onPress={() => {
                    setWho(s);
                    setMessage(null);
                  }}
                  pressedScale={0.94}
                  accessibilityLabel={`${s.name}, ${t(ROLE_LABELS[s.role])}`}
                >
                  <View style={styles.person}>
                    <StaffAvatar staff={s} />
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {s.name}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t(ROLE_LABELS[s.role])}
                    </Text>
                  </View>
                </PressableScale>
              </Animated.View>
            ))}
          </View>
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={{ alignItems: 'center', gap: space.lg }}>
            <StaffAvatar staff={who} size={64} />
            <PinPad ref={pad} onSubmit={submit} disabled={wait > 0} accent={who.color ?? colors.primary} />
            <Text variant="label" tone={message ? 'danger' : 'muted'} align="center" style={{ minHeight: 20 }}>
              {wait > 0 ? t('Too many wrong PINs. Try again in {wait}s.', { wait }) : (message ?? ' ')}
            </Text>
            <Row style={{ justifyContent: 'center' }}>
              {staff.length > 1 ? <ClayButton label={t('Not me')} icon="account-switch-outline" variant="ghost" size="sm" onPress={() => setWho(null)} /> : null}
              {who.role === 'owner' ? <ClayButton label={t('Forgot PIN?')} icon="lock-question" variant="ghost" size="sm" onPress={() => setRecovering(true)} /> : null}
            </Row>
          </Animated.View>
        )}
        <RecoverySheet owner={who} visible={recovering} onClose={() => setRecovering(false)} onDone={async (s) => {
          setRecovering(false);
          await audit(db, 'pin.reset', s.name);
          await unlockAs(s);
        }} />
      </View>
    </Modal>
  );
}

/** Owner forgot their PIN: prove it with the recovery code or the connected Google account, then choose a new PIN. */
function RecoverySheet({ owner, visible, onClose, onDone }: { owner: Staff | null; visible: boolean; onClose: () => void; onDone: (s: Staff) => void }) {
  const db = useDb();
  const { settings } = useSettings();
  const account = useAccount();
  const [mode, setMode] = useState<'code' | 'google'>('code');
  const [secret, setSecret] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setSecret('');
      setPin('');
      setPin2('');
      setError(null);
      setMode(settings.staffRecoveryHash ? 'code' : 'google');
    }
  }, [visible, settings.staffRecoveryHash]);
  if (!owner) return null;

  const save = async () => {
    setError(null);
    const p = pinProblem(pin);
    if (p) return setError(p);
    if (pin !== pin2) return setError(t('The two PINs don’t match'));
    setBusy(true);
    try {
      if (mode === 'code') {
        const ok = !!settings.staffRecoveryHash && !!settings.staffRecoverySalt && verifyPin(normaliseRecoveryCode(secret), settings.staffRecoverySalt, settings.staffRecoveryHash);
        if (!ok) throw new Error(t('That recovery code is not right.'));
      } else {
        await account.confirmOwner();
      }
      await changePin(db, owner.id, pin);
      successFeedback();
      onDone(owner);
    } catch (e) {
      errorFeedback();
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Reset owner PIN')}
      subtitle={mode === 'code' ? t('Enter the recovery code you wrote down when you turned on staff PINs.') : t('Choose the Google account this shop backs up to, then set a new PIN.')}
      footer={<ClayButton label={t('Set new PIN')} icon="lock-reset" onPress={save} loading={busy} full />}
    >
      {mode === 'code' ? (
        <Field label={t('Recovery code')} value={secret} onChangeText={setSecret} placeholder={t('XXXX-XXXX')} autoCapitalize="characters" autoCorrect={false} />
      ) : account.user ? (
        <Text variant="caption" tone="soft">
          {t('Google will ask you to pick {email} when you tap “Set new PIN”.', { email: account.user.email })}
        </Text>
      ) : null}
      {account.user && settings.staffRecoveryHash ? (
        <ClayButton
          label={mode === 'code' ? t('Use my Google account instead') : t('Use the recovery code instead')}
          variant="ghost"
          size="sm"
          onPress={() => {
            setMode(mode === 'code' ? 'google' : 'code');
            setSecret('');
          }}
        />
      ) : null}
      {mode === 'google' && !account.user ? (
        <Text variant="caption" tone="warning">
          {t('No recovery code was saved and Google Drive backup is not connected. Reinstalling the app and restoring a backup is the only way back in.')}
        </Text>
      ) : null}
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label={t('New PIN')} value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={6} />
        <Field containerStyle={{ flex: 1 }} label={t('Again')} value={pin2} onChangeText={setPin2} keyboardType="number-pad" secureTextEntry maxLength={6} />
      </Row>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

function ApprovalSheet() {
  const db = useDb();
  const toast = useToast();
  const { approval, settleApproval, current } = useStaff();
  const { settings } = useSettings();
  const pad = useRef<PinPadHandle>(null);
  const [wrong, setWrong] = useState(0);
  useEffect(() => {
    if (approval) setWrong(0);
  }, [approval]);
  const opts = { cashierCanDiscount: settings.cashierCanDiscount, cashierCanReturn: settings.cashierCanReturn };

  const submit = async (pin: string) => {
    if (!approval) return;
    const approver = await findByPin(db, pin, (s) => s.id !== current?.id && can(s.role, approval.perm, opts));
    if (approver) {
      successFeedback();
      toast.show(t('Approved by {name}', { name: approver.name }), 'success', 'shield-check');
      settleApproval(approver);
      return;
    }
    errorFeedback();
    pad.current?.shake();
    const n = wrong + 1;
    setWrong(n);
    if (n >= 5) {
      toast.show(t('Too many wrong PINs'), 'danger');
      settleApproval(null);
    }
  };

  return (
    <Sheet
      visible={!!approval}
      onClose={() => settleApproval(null)}
      title={t('Approval needed')}
      subtitle={approval ? t('{what}: ask a manager or the owner to enter their PIN.', { what: approval.what }) : undefined}
    >
      <View style={{ alignItems: 'center', paddingVertical: space.sm, gap: space.md }}>
        <PinPad ref={pad} onSubmit={submit} accent={colors.teal} />
        <Text variant="label" tone={wrong ? 'danger' : 'muted'}>
          {wrong ? t('Not an approving PIN. Try again.') : t('Their PIN, not yours')}
        </Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  lock: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg },
  people: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md, maxWidth: 520 },
  person: {
    width: 128,
    alignItems: 'center',
    gap: 6,
    padding: space.md,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
  },
});
