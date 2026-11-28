import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import PrimaryButton from './PrimaryButton';

export interface EmptyStateProps {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  message: string;
  actionLabel?: string;
  onActionPress?: () => void;
}

/**
 * Centered empty state (e.g. no history yet, no files selected).
 * The action button is rendered only when a real handler is supplied.
 */
export default function EmptyState({
  icon = 'document-text-outline',
  title,
  message,
  actionLabel,
  onActionPress,
}: EmptyStateProps): React.JSX.Element {
  const { colors, radius, spacing, typography, shadows } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radius.lg,
          padding: spacing.xl,
        },
        shadows.small,
      ]}>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: colors.primaryContainer,
            borderRadius: radius.full,
          },
        ]}>
        <Ionicons name={icon} size={42} color={colors.primary} />
      </View>
      <Text
        style={[
          typography.subtitle,
          { color: colors.text, marginTop: spacing.md, textAlign: 'center' },
        ]}>
        {title}
      </Text>
      <Text
        style={[
          typography.bodySmall,
          {
            color: colors.textSecondary,
            marginTop: spacing.xs,
            textAlign: 'center',
            maxWidth: 260,
          },
        ]}>
        {message}
      </Text>
      {actionLabel && onActionPress ? (
        <View style={styles.actionWrap}>
          <PrimaryButton title={actionLabel} icon="add-circle-outline" onPress={onActionPress} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  actionWrap: {
    marginTop: 20,
    width: '100%',
  },
  container: {
    alignItems: 'center',
    borderWidth: 1,
    justifyContent: 'center',
  },
  iconCircle: {
    alignItems: 'center',
    height: 96,
    justifyContent: 'center',
    width: 96,
  },
});
