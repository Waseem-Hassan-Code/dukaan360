import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { colors, enterItem, radius, space } from '@/theme';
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

export default function StaffScreen() {
  return (
    <Guard perm="staff" title="Staff & PINs">
      <StaffManager />
    </Guard>
  );
}

const LOCK_CHOICES: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Straight away' },
  { value: 1, label: '1 min' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' },
  { value: -1, label: 'Never' },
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
        <Header title="Staff & PINs" subtitle="Several people, one till" back />
        <Animated.View entering={enterItem(0)}>
          <Clay rounded="xl" style={{ gap: space.md }}>
            <IconBlob name="account-group-outline" color={colors.teal} soft={colors.tealSoft} size={64} />
            <Text variant="heading">Give each person their own PIN</Text>
            {[
              'Every sale, payment and expense records who made it',
              'Cashiers can’t see profit, change prices or open settings',
              'A manager’s PIN approves a discount or a return on the spot',
              'The app locks itself when it’s been left alone',
            ].map((t) => (
              <Row key={t} style={{ alignItems: 'flex-start' }}>
                <IconBlob name="check" color={colors.success} soft={colors.successSoft} size={24} />
                <Text variant="body" tone="soft" style={{ flex: 1 }}>
                  {t}
                </Text>
              </Row>
            ))}
            <ClayButton label="Turn on staff PINs" icon="shield-account-outline" onPress={() => setEnabling(true)} full />
            <Text variant="caption" tone="muted">
              You become the owner. Add your staff after that.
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
              title: 'Write down your recovery code',
              message: `If you ever forget your owner PIN, this code lets you set a new one: ${code}`,
              details: ['Keep it somewhere safe, away from the phone', 'You can make a new code later from this screen'],
              confirmLabel: 'I’ve written it down',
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
      <Header title="Staff & PINs" subtitle={`${staffApi.staff.length} people`} back />

      <Clay rounded="xl" style={{ gap: 2 }}>
        {staffApi.staff.map((s, i) => (
          <View key={s.id}>
            {i > 0 ? <Divider /> : null}
            <PressableScale pressedScale={0.98} onPress={() => setEditing(s)} accessibilityLabel={`${s.name}, ${ROLE_LABELS[s.role]}`}>
              <Row style={{ paddingVertical: 6 }}>
                <StaffAvatar staff={s} size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">
                    {s.name}
                    {staffApi.current?.id === s.id ? ' (you)' : ''}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {s.lastLoginAt ? `Last in ${formatDateTime(s.lastLoginAt, locale)}` : 'Not signed in yet'}
                  </Text>
                </View>
                <Badge label={ROLE_LABELS[s.role]} tone={s.role === 'owner' ? 'primary' : s.role === 'manager' ? 'teal' : 'neutral'} />
              </Row>
            </PressableScale>
          </View>
        ))}
      </Clay>
      <ClayButton label="Add staff member" icon="account-plus-outline" onPress={() => setEditing('new')} />

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        Lock and permissions
      </Text>
      <Clay rounded="xl" style={{ gap: space.md }}>
        <Text variant="label" tone="soft">
          Lock the app when it has been away for
        </Text>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          {LOCK_CHOICES.map((c) => (
            <Chip key={c.value} label={c.label} selected={settings.lockAfterMinutes === c.value} onPress={() => update({ lockAfterMinutes: c.value })} />
          ))}
        </Row>
        <Divider />
        <Row>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Cashiers can give discounts</Text>
            <Text variant="caption" tone="muted">
              Otherwise a manager approves each one with their PIN
            </Text>
          </View>
          <ClaySwitch value={settings.cashierCanDiscount} onChange={(v) => update({ cashierCanDiscount: v })} accessibilityLabel="Cashiers can give discounts" />
        </Row>
        <Row>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Cashiers can take returns</Text>
            <Text variant="caption" tone="muted">
              Otherwise a manager approves each return
            </Text>
          </View>
          <ClaySwitch value={settings.cashierCanReturn} onChange={(v) => update({ cashierCanReturn: v })} accessibilityLabel="Cashiers can take returns" />
        </Row>
        <Divider />
        {(['manager', 'cashier'] as Role[]).map((r) => (
          <View key={r} style={{ gap: 4 }}>
            <Text variant="bodyStrong">{ROLE_LABELS[r]}</Text>
            <Text variant="caption" tone="muted">
              {permissionsOf(r, opts)
                .map((p) => PERMISSION_LABELS[p])
                .join(' · ')}
            </Text>
          </View>
        ))}
      </Clay>

      <Row>
        <ClayButton
          label="New recovery code"
          icon="key-variant"
          variant="neutral"
          style={{ flex: 1 }}
          full
          onPress={async () => {
            const ok = await confirm({
              title: 'Make a new recovery code?',
              message: 'The old code stops working.',
              confirmLabel: 'Make new code',
              tone: 'warning',
              icon: 'key-variant',
            });
            if (!ok) return;
            const code = staffApi.newRecovery();
            await notify({ title: 'Your new recovery code', message: code, details: ['Write it down and keep it away from the phone'], confirmLabel: 'Done', tone: 'warning', icon: 'key-variant' });
          }}
        />
        <ClayButton
          label="Turn off PINs"
          icon="shield-off-outline"
          variant="neutral"
          style={{ flex: 1 }}
          full
          onPress={async () => {
            const ok = await confirm({
              title: 'Turn off staff PINs?',
              message: 'Anyone holding the phone can use every part of the app. Staff and their history are kept.',
              confirmLabel: 'Turn off',
              tone: 'danger',
              icon: 'shield-off-outline',
            });
            if (ok) await staffApi.disable();
          }}
        />
      </Row>

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        Activity
      </Text>
      <Clay rounded="xl" style={{ gap: 2 }}>
        {(log ?? []).length === 0 ? (
          <Text variant="caption" tone="muted">
            Approvals, PIN changes and restores show here.
          </Text>
        ) : (
          log!.map((a, i) => (
            <View key={a.id}>
              {i > 0 ? <Divider /> : null}
              <View style={{ paddingVertical: 6, gap: 2 }}>
                <Text variant="label">
                  {AUDIT_LABELS[a.action] ?? a.action}
                  {a.detail ? `: ${a.detail}` : ''}
                </Text>
                <Text variant="caption" tone="muted">
                  {[formatDateTime(a.createdAt, locale), a.staffName, a.approvedByName ? `approved by ${a.approvedByName}` : null].filter(Boolean).join(' · ')}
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
    if (!name.trim()) return setError('Enter your name');
    const p = pinProblem(pin);
    if (p) return setError(p);
    if (pin !== pin2) return setError('The two PINs don’t match');
    setBusy(true);
    try {
      await onEnable(name, pin);
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? e.message : 'Could not turn on');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="You are the owner" subtitle={settings.businessName || undefined} footer={<ClayButton label="Turn on" icon="check" onPress={save} loading={busy} full />}>
      <Field label="Your name" value={name} onChangeText={setName} autoFocus />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label="Your PIN (4 to 6 digits)" value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={6} />
        <Field containerStyle={{ flex: 1 }} label="PIN again" value={pin2} onChangeText={setPin2} keyboardType="number-pad" secureTextEntry maxLength={6} />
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
        toast.show(`${name.trim()} added`);
      } else if (s) {
        await updateStaff(db, s.id, { name, role, color });
        if (pin) await changePin(db, s.id, pin);
        toast.show('Saved');
      }
      successFeedback();
      onClose();
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!s) return;
    const ok = await confirm({
      title: `Remove ${s.name}?`,
      message: 'They can no longer sign in. Their past sales keep their name.',
      confirmLabel: 'Remove',
      tone: 'danger',
      icon: 'account-remove-outline',
    });
    if (!ok) return;
    try {
      await deactivateStaff(db, s.id);
      toast.show(`${s.name} removed`, 'info');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove');
    }
  };

  return (
    <Sheet
      visible={!!staff}
      onClose={onClose}
      title={isNew ? 'New staff member' : (s?.name ?? '')}
      footer={
        <Row>
          {s && s.id !== current?.id ? <ClayButton label="Remove" icon="account-remove-outline" variant="neutral" onPress={remove} /> : null}
          <ClayButton label={isNew ? 'Add' : 'Save'} icon="check" onPress={save} loading={busy} style={{ flex: 1 }} full />
        </Row>
      }
    >
      <Field label="Name" value={name} onChangeText={setName} autoFocus={isNew} />
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          Role
        </Text>
        {(['cashier', 'manager', 'owner'] as Role[]).map((r) => (
          <PressableScale key={r} pressedScale={0.98} onPress={() => setRole(r)} accessibilityRole="radio" accessibilityState={{ selected: role === r }} accessibilityLabel={ROLE_LABELS[r]}>
            <Row style={[styles.role, role === r && styles.roleOn]}>
              <View style={[styles.radio, role === r && { borderColor: colors.primary }]}>{role === r ? <View style={styles.radioDot} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{ROLE_LABELS[r]}</Text>
                <Text variant="caption" tone="muted">
                  {ROLE_HINTS[r]}
                </Text>
              </View>
            </Row>
          </PressableScale>
        ))}
      </View>
      <Row style={{ flexWrap: 'wrap' }} gap={8}>
        {STAFF_COLORS.map((c) => (
          <PressableScale key={c} onPress={() => setColor(c)} pressedScale={0.9} accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: color === c }}>
            <View style={[styles.swatch, { backgroundColor: c }, color === c && styles.swatchOn]} />
          </PressableScale>
        ))}
      </Row>
      <Field
        label={isNew ? 'PIN (4 to 6 digits)' : 'New PIN (leave empty to keep)'}
        value={pin}
        onChangeText={setPin}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        hint="Each person needs a different PIN"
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
  swatchOn: { borderWidth: 3, borderColor: '#fff', boxShadow: '0 0 0 2px rgba(43,33,24,0.5)' },
});
