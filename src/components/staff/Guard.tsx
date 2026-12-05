import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { colors, space } from '@/theme';
import { Clay, ClayButton, Header, IconBlob, ScrollScreen, Text } from '@/components/ui';
import { useStaff } from '@/state/staff';
import { PERMISSION_LABELS, type Permission } from '@/lib/permissions';
import { t } from '@/i18n';

/**
 * Wraps a whole screen that needs a permission. Someone without it sees a
 * locked card and can ask a manager or the owner to approve with their PIN
 * (for this visit only).
 */
export function Guard({ perm, title, children }: { perm: Permission; title: string; children: ReactNode }) {
  const { can, allow, current } = useStaff();
  const [approved, setApproved] = useState(false);
  if (can(perm) || approved) return <>{children}</>;
  return (
    <ScrollScreen tabBar={false}>
      <Header title={title} back />
      <Clay rounded="xl" style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xl }}>
        <IconBlob name="lock-outline" color={colors.warning} soft={colors.warningSoft} size={64} />
        <Text variant="heading" align="center">
          {current ? t('Not available for {name}', { name: current.name }) : t('Not available for you')}
        </Text>
        <Text variant="body" tone="soft" align="center">
          {t('“{what}” is for managers or the owner.', { what: t(PERMISSION_LABELS[perm]) })}
        </Text>
        <View style={{ alignSelf: 'stretch', gap: space.sm }}>
          <ClayButton
            label={t('Ask for approval')}
            icon="shield-key-outline"
            onPress={async () => {
              if (await allow(perm, t('Open {title}', { title }))) setApproved(true);
            }}
            full
          />
          <ClayButton label={t('Go back')} variant="ghost" onPress={() => router.back()} />
        </View>
      </Clay>
    </ScrollScreen>
  );
}
