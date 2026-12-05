import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, radius, shadows, space } from '@/theme';
import { Backdrop, Chip, Clay, ClayButton, Field, Header, IconButton, Row, Segmented, Text, useToast, useConfirm } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { createParty, getParty, listAreas, removeParty, updateParty } from '@/db/parties';
import type { PartyKind } from '@/db/types';
import { useSettings } from '@/state/settings';
import { successFeedback, warningFeedback } from '@/state/feedback';
import { customerWord } from '@/lib/business';
import { moneyToInput, parseMoney } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';

type OpeningSide = 'they_owe' | 'we_owe';

function PartyEditorInner() {
  const params = useLocalSearchParams<{ id: string; kind?: PartyKind }>();
  const isNew = params.id === 'new';
  const partyId = isNew ? null : Number(params.id);
  const db = useDb();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { settings, money } = useSettings();
  const word = customerWord(settings.businessType);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [kind, setKind] = useState<PartyKind>(params.kind ?? 'customer');
  const [tier, setTier] = useState<'retail' | 'wholesale'>(
    settings.businessType === 'wholesale' || settings.businessType === 'distributor' ? 'wholesale' : 'retail',
  );
  const [limit, setLimit] = useState('');
  const [note, setNote] = useState('');
  const [opening, setOpening] = useState('');
  const [side, setSide] = useState<OpeningSide>(params.kind === 'supplier' ? 'we_owe' : 'they_owe');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const { data: areas } = useQuery((d) => listAreas(d), [], ['parties']);
  const { data: party } = useQuery((d) => (partyId ? getParty(d, partyId) : Promise.resolve(null)), [partyId], ['parties']);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!party || loaded) return;
    setLoaded(true);
    setName(party.name);
    setPhone(party.phone ?? '');
    setAddress(party.address ?? '');
    setArea(party.area ?? '');
    setKind(party.kind);
    setTier(party.priceTier);
    setLimit(moneyToInput(party.creditLimit, money.decimals));
    setNote(party.note ?? '');
  }, [party, loaded, money.decimals]);

  useEffect(() => {
    if (isNew) setSide(kind === 'supplier' ? 'we_owe' : 'they_owe');
  }, [kind, isNew]);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Name is required';
    const lim = limit.trim() ? parseMoney(limit) : null;
    if (limit.trim() && (lim == null || lim < 0)) e.limit = 'Enter a valid amount';
    const open = opening.trim() ? parseMoney(opening) : 0;
    if (open == null || open < 0) e.opening = 'Enter a valid amount';
    if (Object.keys(e).length) {
      warningFeedback();
      setErrors(e);
      return;
    }
    const input = {
      name,
      phone: phone || null,
      address: address || null,
      area: area || null,
      kind,
      priceTier: kind === 'supplier' ? ('retail' as const) : tier,
      creditLimit: kind === 'supplier' ? null : lim,
      note: note || null,
    };
    setSaving(true);
    try {
      if (isNew) {
        const id = await createParty(db, input, side === 'they_owe' ? (open ?? 0) : -(open ?? 0));
        successFeedback();
        router.replace({ pathname: '/party/[id]', params: { id: String(id) } });
      } else if (partyId) {
        await updateParty(db, partyId, input);
        successFeedback();
        toast.show('Saved');
        router.back();
      }
    } catch (err) {
      toast.show(err instanceof Error ? err.message : 'Could not save', 'danger');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!partyId) return;
    confirm({
      title: 'Remove this account?',
      message: 'Accounts with history are archived so old bills stay complete.',
      confirmLabel: 'Remove',
      tone: 'danger',
      icon: 'account-remove-outline',
    }).then(async (ok) => {
      if (!ok) return;
      try {
        const r = await removeParty(db, partyId);
        toast.show(r === 'archived' ? 'Account archived' : 'Account deleted', 'info');
        router.dismissTo('/parties');
      } catch (err) {
        toast.show(err instanceof Error ? err.message : 'Could not remove', 'warning');
      }
    });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header
          title={isNew ? (kind === 'supplier' ? 'New supplier' : `New ${word.toLowerCase()}`) : 'Edit account'}
          back
          right={!isNew ? <IconButton icon="trash-can-outline" color={colors.danger} accessibilityLabel="Remove account" onPress={remove} /> : null}
        />

        <Animated.View entering={enterItem(0)}>
          <Clay rounded="xl" style={styles.card}>
            <Segmented<PartyKind>
              options={[
                { value: 'customer', label: word, icon: 'account-outline' },
                { value: 'supplier', label: 'Supplier', icon: 'truck-delivery-outline' },
                { value: 'both', label: 'Both' },
              ]}
              value={kind}
              onChange={setKind}
              color={kind === 'supplier' ? colors.teal : colors.primary}
            />
            <Field label="Name" value={name} onChangeText={(t) => { setName(t); setErrors({}); }} error={errors.name} icon="account-outline" placeholder={kind === 'supplier' ? 'e.g. Nestlé distributor' : 'e.g. Bismillah General Store'} autoFocus={isNew} />
            <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="phone-outline" />
            <Field label="Address" value={address} onChangeText={setAddress} icon="map-marker-outline" />
            <Field
              label="Area / route (optional)"
              value={area}
              onChangeText={setArea}
              icon="map-marker-path"
              placeholder="e.g. Saddar, Route 3"
              hint="Group shops by delivery route. Used to filter accounts and orders."
            />
            {areas && areas.length > 0 ? (
              <Row style={{ flexWrap: 'wrap' }}>
                {areas.map((a) => (
                  <Chip key={a} label={a} selected={area.trim().toLowerCase() === a.toLowerCase()} onPress={() => setArea(a)} color={colors.plum} />
                ))}
              </Row>
            ) : null}
          </Clay>
        </Animated.View>

        {kind !== 'supplier' ? (
          <Animated.View entering={enterItem(1)}>
            <Clay rounded="xl" style={styles.card}>
              <Text variant="subheading">Selling to this account</Text>
              <Segmented
                options={[
                  { value: 'retail', label: 'Retail prices', icon: 'storefront-outline' },
                  { value: 'wholesale', label: 'Wholesale prices', icon: 'truck-outline' },
                ]}
                value={tier}
                onChange={setTier}
                color={tier === 'wholesale' ? colors.teal : colors.primary}
              />
              <Field
                label="Credit limit (optional)"
                value={limit}
                onChangeText={setLimit}
                keyboardType="decimal-pad"
                prefix={money.currency}
                error={errors.limit}
                hint="You'll be warned before a sale takes them over this amount."
              />
            </Clay>
          </Animated.View>
        ) : null}

        {isNew ? (
          <Animated.View entering={enterItem(2)}>
            <Clay rounded="xl" style={styles.card}>
              <Text variant="subheading">Old balance (optional)</Text>
              <Text variant="caption" tone="muted">
                Anything owed from before you started using the app.
              </Text>
              <Segmented<OpeningSide>
                options={[
                  { value: 'they_owe', label: 'They owe me', icon: 'arrow-bottom-left' },
                  { value: 'we_owe', label: 'I owe them', icon: 'arrow-top-right' },
                ]}
                value={side}
                onChange={setSide}
                color={side === 'they_owe' ? colors.success : colors.danger}
              />
              <Field value={opening} onChangeText={setOpening} keyboardType="decimal-pad" prefix={money.currency} placeholder="0" error={errors.opening} />
            </Clay>
          </Animated.View>
        ) : null}

        <Animated.View entering={enterUp(120)}>
          <Field label="Note (optional)" value={note} onChangeText={setNote} multiline />
        </Animated.View>
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={isNew ? 'Add account' : 'Save'} icon="check" size="lg" onPress={save} loading={saving} full />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 680, width: '100%', alignSelf: 'center' },
  card: { gap: space.md },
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

export default function PartyEditor() {
  return (
    <Guard perm="accountsEdit" title="Account">
      <PartyEditorInner />
    </Guard>
  );
}
