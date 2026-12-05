import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { colors, space } from '@/theme';
import { Clay, ClayButton, Header, IconBlob, ScrollScreen, Text } from '@/components/ui';
import { useStaff } from '@/state/staff';
import { PERMISSION_LABELS, type Permission } from '@/lib/permissions';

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
          Not available for {current?.name ?? 'you'}
        </Text>
        <Text variant="body" tone="soft" align="center">
          “{PERMISSION_LABELS[perm]}” is for managers or the owner.
        </Text>
        <View style={{ alignSelf: 'stretch', gap: space.sm }}>
          <ClayButton
            label="Ask for approval"
            icon="shield-key-outline"
            onPress={async () => {
              if (await allow(perm, `Open ${title}`)) setApproved(true);
            }}
            full
          />
          <ClayButton label="Go back" variant="ghost" onPress={() => router.back()} />
        </View>
      </Clay>
    </ScrollScreen>
  );
}
