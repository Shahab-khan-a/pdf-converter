import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import type { ToolId } from '../types';
import { ToolIllustration, type MockupToolKind } from './DocIllustration';

export interface ToolCardProps {
  tool?: ToolId;
  title: string;
  description?: string;
  subtitle?: string;
  icon: string;
  /** Optional rich 3D-style illustration for featured Home tools. */
  illustration?: MockupToolKind;
  /** Color accent for the icon badge: 'word' (blue) or 'pdf' (red). */
  accent?: 'word' | 'pdf';
  /** Short label shown at the top-right, e.g. "Premium". Omit for free tools. */
  badge?: string;
  disabled?: boolean;
  onPress: () => void;
}

/**
 * Material 3 rounded tool card for the Home / All Tools grids.
 * Matches the clean white card + centered colorful graphic + bottom title + circular arrow CTA.
 */
export default function ToolCard({
  title,
  description,
  subtitle,
  icon,
  illustration,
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
          borderColor: colors.border,
          borderRadius: radius.lg,
          padding: spacing.md,
          opacity: disabled ? 0.5 : pressed ? 0.94 : 1,
          transform: [{ scale: pressed && !disabled ? 0.97 : 1 }],
        },
        shadows.small,
      ]}>
      {badge ? (
        <View
          style={[
            styles.badge,
            {
              backgroundColor: colors.primary,
              borderRadius: radius.full,
              paddingHorizontal: spacing.sm,
              paddingVertical: 3,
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

      <View style={styles.visualWrap}>
        {illustration ? (
          <ToolIllustration kind={illustration} />
        ) : (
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
              size={26}
              color={iconColor}
            />
          </View>
        )}
      </View>

      <View style={styles.bottomRow}>
        <View style={styles.textCol}>
          <Text
            style={[typography.label, { color: colors.text, fontSize: 14.5 }]}
            numberOfLines={1}>
            {title}
          </Text>
          {!illustration && (description ?? subtitle) ? (
            <Text
              style={[
                typography.caption,
                { color: colors.textSecondary, marginTop: 2 },
              ]}
              numberOfLines={1}>
              {description ?? subtitle}
            </Text>
          ) : null}
        </View>
        <View style={[styles.arrowCircle, { backgroundColor: colors.primaryContainer }]}>
          <Ionicons name="arrow-forward" size={14} color={colors.primary} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  arrowCircle: {
    alignItems: 'center',
    borderRadius: 14,
    height: 28,
    justifyContent: 'center',
    marginLeft: 8,
    width: 28,
  },
  badge: {
    position: 'absolute',
    right: 12,
    top: 12,
    zIndex: 1,
  },
  bottomRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  card: {
    borderWidth: 1,
    flex: 1,
    justifyContent: 'space-between',
    minHeight: 118,
  },
  iconCircle: {
    alignItems: 'center',
    height: 50,
    justifyContent: 'center',
    width: 50,
  },
  textCol: {
    flex: 1,
  },
  visualWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
  },
});
