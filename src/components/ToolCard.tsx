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
          borderRadius: radius.lg,
          padding: spacing.md,
          opacity: disabled ? 0.55 : pressed ? 0.92 : 1,
        },
        shadows.small,
      ]}>
      <View style={styles.topRow}>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: circleBg,
              borderRadius: radius.full,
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
        ) : null}
      </View>
      <Text
        style={[typography.label, { color: colors.text, marginTop: spacing.sm }]}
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
  badge: {
    alignSelf: 'flex-start',
  },
  card: {
    flex: 1,
  },
  iconCircle: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
