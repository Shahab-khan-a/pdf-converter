import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import type { ToolId } from '../types';

export interface ToolCardProps {
  tool?: ToolId;
  title: string;
  description?: string;
  subtitle?: string;
  icon: string;
  /** Color accent for the icon badge: 'word' (blue) or 'pdf' (red). */
  accent?: 'word' | 'pdf';
  /** Short label shown at the top-right, e.g. "Premium". Omit for free tools. */
  badge?: string;
  disabled?: boolean;
  onPress: () => void;
}

/**
 * Material 3 rounded tool card for the Home / All Tools grids.
 * One real action (onPress) — no decorative buttons.
 */
export default function ToolCard({
  title,
  description,
  subtitle,
  icon,
  accent = 'word',
  badge,
  disabled = false,
  onPress,
}: ToolCardProps): React.JSX.Element {
  const { isDark, colors, radius, spacing, typography, shadows } = useTheme();
  const circleBg =
    accent === 'pdf' ? colors.secondaryContainer : colors.primaryContainer;
  const iconColor =
    accent === 'pdf'
      ? colors.secondary
      : isDark
        ? colors.onPrimaryContainer
        : colors.primary;
  const accentStrip = accent === 'pdf' ? colors.secondary : colors.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${title}, ${badge}` : title}
      accessibilityHint={description ?? subtitle}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderTopColor: accentStrip,
          borderRadius: radius.lg,
          padding: spacing.md,
          opacity: disabled ? 0.5 : pressed ? 0.94 : 1,
          transform: [{ scale: pressed && !disabled ? 0.97 : 1 }],
        },
        shadows.small,
      ]}>
      <View style={styles.topRow}>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: circleBg,
              borderRadius: radius.md,
            },
          ]}>
          <Ionicons
            name={icon as React.ComponentProps<typeof Ionicons>['name']}
            size={24}
            color={iconColor}
          />
        </View>
        {badge ? (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: colors.primary,
                borderRadius: radius.full,
                paddingHorizontal: spacing.sm,
                paddingVertical: spacing.xs,
              },
            ]}>
            <Text
              style={[
                typography.caption,
                { color: colors.onPrimary, fontWeight: '700' },
              ]}>
              {badge}
            </Text>
          </View>
        ) : (
          <Ionicons
            name="arrow-forward"
            size={16}
            color={colors.textSecondary}
            style={styles.arrow}
          />
        )}
      </View>
      <Text
        style={[typography.label, { color: colors.text, marginTop: spacing.md }]}
        numberOfLines={2}>
        {title}
      </Text>
      {(description ?? subtitle) ? (
        <Text
          style={[
            typography.caption,
            { color: colors.textSecondary, marginTop: spacing.xs },
          ]}
          numberOfLines={2}>
          {description ?? subtitle}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  arrow: {
    marginTop: 4,
    opacity: 0.55,
  },
  badge: {
    alignSelf: 'flex-start',
  },
  card: {
    borderTopWidth: 3,
    borderWidth: 1,
    flex: 1,
  },
  iconCircle: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  topRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
