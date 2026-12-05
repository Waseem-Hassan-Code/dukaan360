import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { colors, enterItem, radius, space, alpha } from '@/theme';
import {
  Badge,
  Chip,
  Clay,
  ClayButton,
  ClaySwitch,
  Divider,
  Field,
  Header,
  IconBlob,
  PressableScale,
  Row,
  ScrollScreen,
  Sheet,
  Text,
  useConfirm,
  useDialog,
  useToast,
} from '@/components/ui';
import { Guard } from '@/components/staff/Guard';
import { StaffAvatar } from '@/components/staff/StaffOverlays';
import { useDb, useQuery } from '@/db/hooks';
import { AUDIT_LABELS, changePin, createStaff, deactivateStaff, listAudit, STAFF_COLORS, updateStaff, type Staff } from '@/db/staff';
import { useStaff } from '@/state/staff';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { permissionsOf, PERMISSION_LABELS, ROLE_HINTS, ROLE_LABELS, type Role } from '@/lib/permissions';
import { pinProblem } from '@/lib/pin';
import { formatDateTime } from '@/lib/dates';
import { t } from '@/i18n';

export default function StaffScreen() {
  return (
    <Guard perm="staff" title={t('Staff & PINs')}>
      <StaffManager />
    </Guard>
  );
}

const LOCK_CHOICES: Array<{ value: number; label: string }> = [
  { value: 0, label: t('Straight away') },
  { value: 1, label: t('1 min') },
  { value: 5, label: t('5 min') },
  { value: 15, label: t('15 min') },
  { value: -1, label: t('Never') },
];

function StaffManager() {
  const staffApi = useStaff();
  const { settings, update, locale } = useSettings();
  const confirm = useConfirm();
  const { notify } = useDialog();
  const [editing, setEditing] = useState<Staff | 'new' | null>(null);
  const [enabling, setEnabling] = useState(false);
  const { data: log } = useQuery((d) => listAudit(d, 40), [], ['staff', 'sales']);
  const opts = { cashierCanDiscount: settings.cashierCanDiscount, cashierCanReturn: settings.cashierCanReturn };

  if (!staffApi.enabled) {
    return (
      <ScrollScreen tabBar={false}>
        <Header title={t('Staff & PINs')} subtitle={t('Several people, one till')} back />
        <Animated.View entering={enterItem(0)}>
          <Clay rounded="xl" style={{ gap: space.md }}>
            <IconBlob name="account-group-outline" color={colors.teal} soft={colors.tealSoft} size={64} />
            <Text variant="heading">{t('Give each person their own PIN')}</Text>
            {[
              t('Every sale, payment and expense records who made it'),
              t('Cashiers can’t see profit, change prices or open settings'),
              t('A manager’s PIN approves a discount or a return on the spot'),
              t('The app locks itself when it’s been left alone'),
            ].map((value) => (
              <Row key={value} style={{ alignItems: 'flex-start' }}>
                <IconBlob name="check" color={colors.success} soft={colors.successSoft} size={24} />
                <Text variant="body" tone="soft" style={{ flex: 1 }}>
                  {value}
                </Text>
              </Row>
            ))}
            <ClayButton label={t('Turn on staff PINs')} icon="shield-account-outline" onPress={() => setEnabling(true)} full />
            <Text variant="caption" tone="muted">
              {t('You become the owner. Add your staff after that.')}
            </Text>
          </Clay>
        </Animated.View>
        <EnableSheet
          visible={enabling}
          onClose={() => setEnabling(false)}
          onEnable={async (name, pin) => {
            const code = await staffApi.enable({ name, pin });
            setEnabling(false);
            successFeedback();
            await notify({
              title: t('Write down your recovery code'),
              message: t('If you ever forget your owner PIN, this code lets you set a new one: {code}', { code }),
              details: [t('Keep it somewhere safe, away from the phone'), t('You can make a new code later from this screen')],
              confirmLabel: t('I’ve written it down'),
              tone: 'warning',
              icon: 'key-variant',
            });
          }}
        />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Staff & PINs')} subtitle={t('{length} people', { length: staffApi.staff.length })} back />

      <Clay rounded="xl" style={{ gap: 2 }}>
        {staffApi.staff.map((s, i) => (
          <View key={s.id}>
            {i > 0 ? <Divider /> : null}
            <PressableScale pressedScale={0.98} onPress={() => setEditing(s)} accessibilityLabel={`${s.name}, ${t(ROLE_LABELS[s.role])}`}>
              <Row style={{ paddingVertical: 6 }}>
                <StaffAvatar staff={s} size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">
                    {s.name}
                    {staffApi.current?.id === s.id ? t(' (you)') : ''}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {s.lastLoginAt ? t('Last in {dateTime}', { dateTime: formatDateTime(s.lastLoginAt, locale) }) : t('Not signed in yet')}
                  </Text>
                </View>
                <Badge label={t(ROLE_LABELS[s.role])} tone={s.role === 'owner' ? 'primary' : s.role === 'manager' ? 'teal' : 'neutral'} />
              </Row>
            </PressableScale>
          </View>
        ))}
      </Clay>
      <ClayButton label={t('Add staff member')} icon="account-plus-outline" onPress={() => setEditing('new')} />

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        {t('Lock and permissions')}
      </Text>
      <Clay rounded="xl" style={{ gap: space.md }}>
        <Text variant="label" tone="soft">
          {t('Lock the app when it has been away for')}
        </Text>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          {LOCK_CHOICES.map((c) => (
            <Chip key={c.value} label={c.label} selected={settings.lockAfterMinutes === c.value} onPress={() => update({ lockAfterMinutes: c.value })} />
          ))}
        </Row>
        <Divider />
        <Row>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{t('Cashiers can give discounts')}</Text>
            <Text variant="caption" tone="muted">
              {t('Otherwise a manager approves each one with their PIN')}
            </Text>
          </View>
          <ClaySwitch value={settings.cashierCanDiscount} onChange={(v) => update({ cashierCanDiscount: v })} accessibilityLabel={t('Cashiers can give discounts')} />
        </Row>
        <Row>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{t('Cashiers can take returns')}</Text>
            <Text variant="caption" tone="muted">
              {t('Otherwise a manager approves each return')}
            </Text>
          </View>
          <ClaySwitch value={settings.cashierCanReturn} onChange={(v) => update({ cashierCanReturn: v })} accessibilityLabel={t('Cashiers can take returns')} />
        </Row>
        <Divider />
        {(['manager', 'cashier'] as Role[]).map((r) => (
          <View key={r} style={{ gap: 4 }}>
            <Text variant="bodyStrong">{t(ROLE_LABELS[r])}</Text>
            <Text variant="caption" tone="muted">
              {permissionsOf(r, opts)
                .map((p) => t(PERMISSION_LABELS[p]))
                .join(' · ')}
            </Text>
          </View>
        ))}
      </Clay>

      <Row>
        <ClayButton
          label={t('New recovery code')}
          icon="key-variant"
          variant="neutral"
          style={{ flex: 1 }}
          full
          onPress={async () => {
            const ok = await confirm({
              title: t('Make a new recovery code?'),
              message: t('The old code stops working.'),
              confirmLabel: t('Make new code'),
              tone: 'warning',
              icon: 'key-variant',
            });
            if (!ok) return;
            const code = staffApi.newRecovery();
            await notify({ title: t('Your new recovery code'), message: code, details: [t('Write it down and keep it away from the phone')], confirmLabel: t('Done'), tone: 'warning', icon: 'key-variant' });
          }}
        />
        <ClayButton
          label={t('Turn off PINs')}
          icon="shield-off-outline"
          variant="neutral"
          style={{ flex: 1 }}
          full
          onPress={async () => {
            const ok = await confirm({
              title: t('Turn off staff PINs?'),
              message: t('Anyone holding the phone can use every part of the app. Staff and their history are kept.'),
              confirmLabel: t('Turn off'),
              tone: 'danger',
              icon: 'shield-off-outline',
            });
            if (ok) await staffApi.disable();
          }}
        />
      </Row>

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        {t('Activity')}
      </Text>
      <Clay rounded="xl" style={{ gap: 2 }}>
        {(log ?? []).length === 0 ? (
          <Text variant="caption" tone="muted">
            {t('Approvals, PIN changes and restores show here.')}
          </Text>
        ) : (
          log!.map((a, i) => (
            <View key={a.id}>
              {i > 0 ? <Divider /> : null}
              <View style={{ paddingVertical: 6, gap: 2 }}>
                <Text variant="label">
                  {t(AUDIT_LABELS[a.action] ?? a.action)}
                  {a.detail ? `: ${a.detail}` : ''}
                </Text>
                <Text variant="caption" tone="muted">
                  {[formatDateTime(a.createdAt, locale), a.staffName, a.approvedByName ? t('approved by {approvedByName}', { approvedByName: a.approvedByName }) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
          ))
        )}
      </Clay>

      <StaffSheet staff={editing} onClose={() => setEditing(null)} />
    </ScrollScreen>
  );
}

function EnableSheet({ visible, onClose, onEnable }: { visible: boolean; onClose: () => void; onEnable: (name: string, pin: string) => Promise<void> }) {
  const { settings } = useSettings();
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setName('');
      setPin('');
      setPin2('');
      setError(null);
    }
  }, [visible]);
  const save = async () => {
    if (!name.trim()) return setError(t('Enter your name'));
    const p = pinProblem(pin);
    if (p) return setError(p);
    if (pin !== pin2) return setError(t('The two PINs don’t match'));
    setBusy(true);
    try {
      await onEnable(name, pin);
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? t(e.message) : t('Could not turn on'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('You are the owner')} subtitle={settings.businessName || undefined} footer={<ClayButton label={t('Turn on')} icon="check" onPress={save} loading={busy} full />}>
      <Field label={t('Your name')} value={name} onChangeText={setName} autoFocus />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label={t('Your PIN (4 to 6 digits)')} value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={6} />
        <Field containerStyle={{ flex: 1 }} label={t('PIN again')} value={pin2} onChangeText={setPin2} keyboardType="number-pad" secureTextEntry maxLength={6} />
      </Row>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

function StaffSheet({ staff, onClose }: { staff: Staff | 'new' | null; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const confirm = useConfirm();
  const { current } = useStaff();
  const isNew = staff === 'new';
  const s = staff && staff !== 'new' ? staff : null;
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('cashier');
  const [color, setColor] = useState<string>(STAFF_COLORS[0]);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!staff) return;
    setError(null);
    setPin('');
    if (s) {
      setName(s.name);
      setRole(s.role);
      setColor(s.color ?? STAFF_COLORS[0]);
    } else {
      setName('');
      setRole('cashier');
      setColor(STAFF_COLORS[Math.floor(Math.random() * STAFF_COLORS.length)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);

  const save = async () => {
    setError(null);
    setBusy(true);
    try {
      if (isNew) {
        await createStaff(db, { name, role, pin, color });
        toast.show(t('{name} added', { name: name.trim() }));
      } else if (s) {
        await updateStaff(db, s.id, { name, role, color });
        if (pin) await changePin(db, s.id, pin);
        toast.show(t('Saved'));
      }
      successFeedback();
      onClose();
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!s) return;
    const ok = await confirm({
      title: t('Remove {name}?', { name: s.name }),
      message: t('They can no longer sign in. Their past sales keep their name.'),
      confirmLabel: t('Remove'),
      tone: 'danger',
      icon: 'account-remove-outline',
    });
    if (!ok) return;
    try {
      await deactivateStaff(db, s.id);
      toast.show(t('{name} removed', { name: s.name }), 'info');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not remove'));
    }
  };

  return (
    <Sheet
      visible={!!staff}
      onClose={onClose}
      title={isNew ? t('New staff member') : (s?.name ?? '')}
      footer={
        <Row>
          {s && s.id !== current?.id ? <ClayButton label={t('Remove')} icon="account-remove-outline" variant="neutral" onPress={remove} /> : null}
          <ClayButton label={isNew ? t('Add') : t('Save')} icon="check" onPress={save} loading={busy} style={{ flex: 1 }} full />
        </Row>
      }
    >
      <Field label={t('Name')} value={name} onChangeText={setName} autoFocus={isNew} />
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          {t('Role')}
        </Text>
        {(['cashier', 'manager', 'owner'] as Role[]).map((r) => (
          <PressableScale key={r} pressedScale={0.98} onPress={() => setRole(r)} accessibilityRole="radio" accessibilityState={{ selected: role === r }} accessibilityLabel={t(ROLE_LABELS[r])}>
            <Row style={[styles.role, role === r && styles.roleOn]}>
              <View style={[styles.radio, role === r && { borderColor: colors.primary }]}>{role === r ? <View style={styles.radioDot} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{t(ROLE_LABELS[r])}</Text>
                <Text variant="caption" tone="muted">
                  {t(ROLE_HINTS[r])}
                </Text>
              </View>
            </Row>
          </PressableScale>
        ))}
      </View>
      <Row style={{ flexWrap: 'wrap' }} gap={8}>
        {STAFF_COLORS.map((c) => (
          <PressableScale key={c} onPress={() => setColor(c)} pressedScale={0.9} accessibilityLabel={t('Colour {c}', { c })} accessibilityState={{ selected: color === c }}>
            <View style={[styles.swatch, { backgroundColor: c }, color === c && styles.swatchOn]} />
          </PressableScale>
        ))}
      </Row>
      <Field
        label={isNew ? t('PIN (4 to 6 digits)') : t('New PIN (leave empty to keep)')}
        value={pin}
        onChangeText={setPin}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        hint={t('Each person needs a different PIN')}
      />
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  role: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.sunken },
  roleOn: { backgroundColor: colors.primarySoft },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  swatch: { width: 34, height: 34, borderRadius: 17 },
  swatchOn: { borderWidth: 3, borderColor: colors.white, boxShadow: `0 0 0 2px ${alpha(colors.ink, 0.5)}` },
});
