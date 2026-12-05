import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, layoutTransition, radius, shadows, space } from '@/theme';
import { Backdrop, ClayButton, EmptyState, Field, Header, Icon, PressableScale, Row, Sheet, Text, useConfirm } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { CATEGORY_COLORS, createCategory, deleteCategory, listCategories, updateCategory } from '@/db/categories';
import type { Category } from '@/db/types';
import { Guard } from '@/components/staff/Guard';
import { t, tn } from '@/i18n';

function CategoriesInner() {
  const db = useDb();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const { data: categories } = useQuery((d) => listCategories(d), [], ['categories', 'products']);
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(CATEGORY_COLORS[0]);
  const [error, setError] = useState<string | null>(null);

  const open = (c: Category | 'new') => {
    setEditing(c);
    setName(c === 'new' ? '' : c.name);
    setColor(c === 'new' ? CATEGORY_COLORS[(categories?.length ?? 0) % CATEGORY_COLORS.length] : c.color);
    setError(null);
  };

  const save = async () => {
    if (!name.trim()) return setError(t('Enter a name'));
    if (editing === 'new') await createCategory(db, name, color);
    else if (editing) await updateCategory(db, editing.id, { name, color });
    setEditing(null);
  };

  const remove = async () => {
    if (!editing || editing === 'new') return;
    const c = editing;
    const ok = await confirm({
      title: t('Delete {name}?', { name: c.name }),
      message: t('Its products stay, without a category.'),
      confirmLabel: t('Delete'),
      tone: 'danger',
      icon: 'trash-can-outline',
    });
    if (!ok) return;
    await deleteCategory(db, c.id);
    setEditing(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 110 }]}>
        <Header title={t('Categories')} subtitle={t('Colours show on product tiles')} back />
        {categories && categories.length === 0 ? (
          <EmptyState icon="shape-outline" title={t('No categories')} message={t('Group products like Drinks, Snacks or Hardware.')} />
        ) : null}
        {categories?.map((c, i) => (
          <Animated.View key={c.id} entering={enterItem(i)} layout={layoutTransition}>
            <PressableScale onPress={() => open(c)} pressedScale={0.98} accessibilityLabel={t('Edit {name}', { name: c.name })}>
              <Row style={styles.row}>
                <View style={[styles.swatch, { backgroundColor: c.color }]} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{c.name}</Text>
                  <Text variant="caption" tone="muted">
                    {tn('{count} product', '{count} products', c.productCount ?? 0)}
                  </Text>
                </View>
                <Icon name="pencil-outline" color={colors.faint} />
              </Row>
            </PressableScale>
          </Animated.View>
        ))}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={t('New category')} icon="plus" size="lg" onPress={() => open('new')} full />
      </View>

      <Sheet
        visible={editing != null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? t('New category') : t('Edit category')}
        footer={
          <Row>
            {editing && editing !== 'new' ? <ClayButton label={t('Delete')} variant="neutral" icon="trash-can-outline" onPress={remove} /> : null}
            <ClayButton label={t('Save')} icon="check" onPress={save} style={{ flex: 1 }} full />
          </Row>
        }
      >
        <Field label={t('Name')} value={name} onChangeText={(text) => { setName(text); setError(null); }} error={error} autoFocus />
        <Text variant="label" tone="soft">
          {t('Colour')}
        </Text>
        <Row style={{ flexWrap: 'wrap', gap: space.md }}>
          {CATEGORY_COLORS.map((c) => (
            <PressableScale key={c} onPress={() => setColor(c)} haptic pressedScale={0.88} accessibilityLabel={t('Colour {c}', { c })} accessibilityState={{ selected: color === c }}>
              <View style={[styles.colorDot, { backgroundColor: c }, color === c && styles.colorSelected]}>
                {color === c ? <Icon name="check" size={20} color={colors.white} /> : null}
              </View>
            </PressableScale>
          ))}
        </Row>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' },
  row: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, boxShadow: shadows.soft, gap: space.md },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 12,
    boxShadow: 'inset -3px -4px 6px rgba(0,0,0,0.18), inset 3px 3px 5px rgba(255,255,255,0.35)',
  },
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
  colorDot: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'inset -3px -4px 6px rgba(0,0,0,0.18), inset 3px 3px 5px rgba(255,255,255,0.35)',
  },
  colorSelected: { transform: [{ scale: 1.12 }] },
});

export default function Categories() {
  return (
    <Guard perm="productsEdit" title={t('Categories')}>
      <CategoriesInner />
    </Guard>
  );
}
