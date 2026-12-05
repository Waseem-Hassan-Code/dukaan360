import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { alpha, colors, enterItem, radius, shadows, space, hl, sh } from '@/theme';
import { Badge, ClayButton, EmptyState, Field, Icon, PressableScale, Row, Segmented, Sheet, Text } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { createParty, listParties, type PartyFilter } from '@/db/parties';
import type { Party, PartyKind } from '@/db/types';
import { balanceSide } from '@/lib/credit';
import { formatMoney, type Money, type MoneyFormat } from '@/lib/money';
import { formatDate } from '@/lib/dates';
import { t } from '@/i18n';

const AVATAR_COLORS = [colors.primary, colors.teal, colors.sky, colors.plum, colors.warning, colors.success];

export function initials(name: string): string {
  const words = name
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9À-￿]+/, ''))
    .filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '•';
}

export function PartyAvatar({ name, id, size = 44 }: { name: string; id: number; size?: number }) {
  const c = AVATAR_COLORS[id % AVATAR_COLORS.length];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.36,
        backgroundColor: alpha(c, 0.16),
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: `inset 0px 0px 0px 1px ${hl(0.6)}, inset -2px -3px 6px ${sh(0.08)}`,
      }}
    >
      <Text variant="bodyStrong" color={c}>
        {initials(name)}
      </Text>
    </View>
  );
}

export const BALANCE_COPY = {
  receive: { label: t('To receive'), color: colors.success },
  pay: { label: t('To pay'), color: colors.danger },
  settled: { label: t('Settled'), color: colors.muted },
} as const;

/** Signed balance shown the way people read it: amount + "to receive"/"to pay". */
export function BalanceText({
  balance,
  money,
  align = 'right',
  size = 'md',
}: {
  balance: Money;
  money: MoneyFormat;
  align?: 'left' | 'right';
  size?: 'md' | 'lg';
}) {
  const side = balanceSide(balance);
  const copy = BALANCE_COPY[side];
  return (
    <View style={{ alignItems: align === 'right' ? 'flex-end' : 'flex-start' }}>
      <Text variant={size === 'lg' ? 'title' : 'amount'} color={side === 'settled' ? colors.inkSoft : copy.color} style={{ fontVariant: ['tabular-nums'] }}>
        {formatMoney(Math.abs(balance), money)}
      </Text>
      <Text variant="caption" color={copy.color}>
        {copy.label}
      </Text>
    </View>
  );
}

export function PartyRow({ party, money, index, onPress }: { party: Party; money: MoneyFormat; index: number; onPress: () => void }) {
  return (
    <Animated.View entering={enterItem(index)}>
      <PressableScale onPress={onPress} pressedScale={0.98} accessibilityLabel={party.name}>
        <View style={styles.row}>
          <PartyAvatar name={party.name} id={party.id} />
          <View style={{ flex: 1, gap: 2 }}>
            <Row gap={6}>
              <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                {party.name}
              </Text>
              {party.kind === 'both' ? <Badge label={t('Both')} tone="plum" /> : null}
              {party.priceTier === 'wholesale' && party.kind !== 'supplier' ? <Icon name="truck-outline" size={14} color={colors.teal} /> : null}
            </Row>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {[party.phone, party.lastActivity ? t('Last: {date}', { date: formatDate(party.lastActivity) }) : t('No activity yet')].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <BalanceText balance={party.balance} money={money} />
        </View>
      </PressableScale>
    </Animated.View>
  );
}

/**
 * Pick a customer or supplier for a bill, or add one on the spot.
 * `onPick(null)` means walk-in (when allowed).
 */
export function PartyPicker({
  visible,
  onClose,
  onPick,
  kind,
  money,
  allowWalkIn,
  title,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (p: Party | null) => void;
  kind: 'customer' | 'supplier';
  money: MoneyFormat;
  allowWalkIn?: boolean;
  title?: string;
}) {
  const db = useDb();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [tier, setTier] = useState<'retail' | 'wholesale'>('retail');
  const [error, setError] = useState<string | null>(null);
  const filter: PartyFilter = kind === 'customer' ? 'customers' : 'suppliers';
  const { data } = useQuery((d) => listParties(d, { filter, search, limit: 200 }), [filter, search, visible], ['parties']);

  const list = useMemo(() => data ?? [], [data]);

  const add = async () => {
    if (!name.trim()) return setError(t('Enter a name'));
    const partyKind: PartyKind = kind;
    const id = await createParty(db, {
      name,
      phone: phone || null,
      address: null,
      kind: partyKind,
      priceTier: kind === 'customer' ? tier : 'retail',
      creditLimit: null,
      note: null,
    });
    onPick({
      id,
      name: name.trim(),
      phone: phone.trim() || null,
      address: null,
      area: null,
      kind: partyKind,
      priceTier: kind === 'customer' ? tier : 'retail',
      creditLimit: null,
      note: null,
      active: true,
      createdAt: new Date().toISOString(),
      balance: 0,
      lastActivity: null,
    });
    setAdding(false);
    setName('');
    setPhone('');
    setSearch('');
  };

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        setAdding(false);
        onClose();
      }}
      title={title ?? (kind === 'customer' ? t('Choose customer') : t('Choose supplier'))}
      subtitle={kind === 'customer' ? t('Their bill goes on their account') : t('The bill goes on their account')}
      footer={
        adding ? (
          <Row>
            <ClayButton label={t('Cancel')} variant="neutral" onPress={() => setAdding(false)} />
            <ClayButton label={t('Add and use')} icon="check" onPress={add} style={{ flex: 1 }} full />
          </Row>
        ) : (
          <Row>
            {allowWalkIn ? (
              <ClayButton
                label={t('Walk-in')}
                variant="neutral"
                icon="walk"
                onPress={() => {
                  onPick(null);
                }}
              />
            ) : null}
            <ClayButton
              label={(kind === 'customer' ? t('New customer') : t('New supplier'))}
              icon="account-plus-outline"
              onPress={() => {
                setName(search);
                setError(null);
                setAdding(true);
              }}
              style={{ flex: 1 }}
              full
            />
          </Row>
        )
      }
    >
      {adding ? (
        <View style={{ gap: space.md }}>
          <Field label={t('Name')} value={name} onChangeText={(text) => { setName(text); setError(null); }} autoFocus error={error} icon="account-outline" />
          <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="phone-outline" />
          {kind === 'customer' ? (
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                {t('Prices for this customer')}
              </Text>
              <Segmented
                options={[
                  { value: 'retail', label: t('Retail'), icon: 'storefront-outline' },
                  { value: 'wholesale', label: t('Wholesale'), icon: 'truck-outline' },
                ]}
                value={tier}
                onChange={setTier}
                color={tier === 'wholesale' ? colors.teal : colors.primary}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <>
          <Field value={search} onChangeText={setSearch} placeholder={t('Search name or phone')} icon="magnify" autoCorrect={false} />
          {list.length === 0 ? (
            <EmptyState
              icon="account-search-outline"
              title={search ? t('No match') : kind === 'customer' ? t('No customers yet') : t('No suppliers yet')}
              message={(kind === 'customer' ? t('Add a new customer below.') : t('Add a new supplier below.'))}
            />
          ) : (
            list.map((p, i) => <PartyRow key={p.id} party={p} money={money} index={i} onPress={() => onPick(p)} />)
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
});
