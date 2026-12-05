import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { colors, space } from '@/theme';
import { Chip, ClayButton, Field, Icon, PressableScale, Row, Segmented, Sheet, Text, useToast } from '@/components/ui';
import { PartyAvatar, PartyPicker } from '@/components/parties/PartyBits';
import { useDb } from '@/db/hooks';
import { saveOrder } from '@/db/orders';
import type { OrderType } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { successFeedback, warningFeedback } from '@/state/feedback';
import { addDays, dayKey, startOfDay } from '@/lib/dates';
import { customerWord } from '@/lib/business';
import { formatMoney } from '@/lib/money';
import { t, tn } from '@/i18n';

const DAY_CHOICES = [
  { label: t('Today'), days: 0 },
  { label: t('Tomorrow'), days: 1 },
  { label: t('In 2 days'), days: 2 },
  { label: t('In a week'), days: 7 },
];

/**
 * Saves the cart as a quotation (price offer) or an order to deliver later.
 * Stock is not touched until the order is delivered and billed.
 */
export function SaveOrderSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const { cart, totals, setParty, clear } = useCart();
  const { settings, money } = useSettings();
  const [type, setType] = useState<OrderType>('order');
  const [days, setDays] = useState<number | null>(1);
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const party = cart.party ?? null;
  const word = customerWord(settings.businessType);

  useEffect(() => {
    if (!visible) return;
    setType(settings.businessType === 'retail' ? 'quote' : 'order');
    setDays(settings.businessType === 'retail' ? settings.quoteValidDays : 1);
    setNote(cart.note);
    setName(cart.customerName);
  }, [visible, settings.businessType, settings.quoteValidDays, cart.note, cart.customerName]);

  useEffect(() => {
    setDays(type === 'quote' ? settings.quoteValidDays : 1);
  }, [type, settings.quoteValidDays]);

  const save = async () => {
    if (type === 'order' && !party) {
      warningFeedback();
      setPicking(true);
      return;
    }
    setSaving(true);
    try {
      const id = await saveOrder(db, {
        type,
        totals,
        kind: cart.kind,
        partyId: party?.id ?? null,
        customerName: party ? undefined : name,
        dueDate: days == null ? null : dayKey(addDays(startOfDay(), days)),
        note,
        numberPrefix: type === 'quote' ? settings.quotePrefix : settings.orderPrefix,
      });
      successFeedback();
      clear();
      onClose();
      toast.show(type === 'quote' ? t('Quotation saved') : t('Order booked'), 'success', 'clipboard-check-outline');
      router.push({ pathname: '/order/[id]', params: { id: String(id) } });
    } catch (e) {
      toast.show(e instanceof Error ? t(e.message) : t('Could not save'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Sheet
        visible={visible && !picking}
        onClose={onClose}
        title={t('Save for later')}
        subtitle={tn('{count} line · {money} · stock is not reduced yet', '{count} lines · {money} · stock is not reduced yet', totals.lineCount, { money: formatMoney(totals.total, money) })}
        footer={
          <ClayButton
            label={type === 'quote' ? t('Save quotation') : t('Book order')}
            icon="clipboard-check-outline"
            variant={type === 'quote' ? 'teal' : 'primary'}
            onPress={save}
            loading={saving}
            full
          />
        }
      >
        <Segmented<OrderType>
          options={[
            { value: 'order', label: t('Order to deliver'), icon: 'truck-delivery-outline' },
            { value: 'quote', label: t('Quotation'), icon: 'file-document-edit-outline' },
          ]}
          value={type}
          onChange={setType}
          color={type === 'quote' ? colors.teal : colors.primary}
        />
        <Text variant="caption" tone="muted">
          {type === 'order'
            ? t('Book what a {word} wants now; deliver and bill it later from Orders.', { word: t(word).toLowerCase() })
            : t('A price offer you can share as PDF and turn into a sale if accepted.')}
        </Text>

        <PressableScale onPress={() => setPicking(true)} pressedScale={0.98} haptic accessibilityLabel={t('Choose {word}', { word: t(word).toLowerCase() })}>
          <Row style={{ padding: space.md, borderRadius: 16, backgroundColor: colors.sunken }} gap={space.md}>
            {party ? <PartyAvatar name={party.name} id={party.id} size={38} /> : <Icon name="account-search-outline" size={26} color={colors.muted} />}
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{party ? party.name : t('Choose {word}', { word: t(word).toLowerCase() })}</Text>
              <Text variant="caption" tone="muted">
                {party ? t('Tap to change') : type === 'order' ? t('Needed for an order') : t('Optional for a quotation')}
              </Text>
            </View>
            <Icon name="chevron-right" color={colors.faint} />
          </Row>
        </PressableScale>
        {!party && type === 'quote' ? <Field label={t('Quotation for (name)')} value={name} onChangeText={setName} placeholder={t('e.g. Hotel Grand')} /> : null}

        <View style={{ gap: space.sm }}>
          <Text variant="label" tone="soft">
            {type === 'quote' ? t('Valid for') : t('Deliver')}
          </Text>
          <Row style={{ flexWrap: 'wrap' }}>
            {type === 'quote'
              ? [3, 7, 15, 30].map((d) => <Chip key={d} label={t('{d} days', { d })} selected={days === d} onPress={() => setDays(d)} color={colors.teal} />)
              : DAY_CHOICES.map((c) => <Chip key={c.label} label={c.label} selected={days === c.days} onPress={() => setDays(c.days)} />)}
            {type === 'order' ? <Chip label={t('No date')} selected={days == null} onPress={() => setDays(null)} /> : null}
          </Row>
        </View>
        <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. Deliver after 4 pm')} />
      </Sheet>
      <PartyPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setPicking(false);
          setParty(p ? { id: p.id, name: p.name, phone: p.phone, priceTier: p.priceTier, creditLimit: p.creditLimit } : null);
        }}
        kind="customer"
        money={money}
        allowWalkIn={type === 'quote'}
        title={t('Choose {word}', { word: t(word).toLowerCase() })}
      />
    </>
  );
}
