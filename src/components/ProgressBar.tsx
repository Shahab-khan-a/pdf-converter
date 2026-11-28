import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme';

export interface ProgressBarProps {
  /**
   * Real determinate progress, 0–100, from the conversion engine
   * (pages/bytes actually processed). Never pass a timer-driven value.
   */
  percent: number;
  message?: string;
  showPercent?: boolean;
}

/** Determinate progress bar with smooth width interpolation. */
export default function ProgressBar({
  percent,
  message,
  showPercent = true,
}: ProgressBarProps): React.JSX.Element {
  const { colors, radius, spacing, typography } = useTheme();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const anim = useRef(new Animated.Value(clamped)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: clamped,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [anim, clamped]);

  const widthInterpolated = anim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  return (
    <View
      style={styles.wrapper}
      accessibilityRole="progressbar"
      accessibilityValue={{ now: clamped, min: 0, max: 100 }}
      accessibilityLabel={message ?? `Conversion ${clamped} percent complete`}>
      <View
        style={[
          styles.track,
          {
            backgroundColor: colors.surfaceVariant,
            borderRadius: radius.full,
            height: 10,
          },
        ]}>
        <Animated.View
          style={{
            backgroundColor: colors.primary,
            borderRadius: radius.full,
            height: 10,
            width: widthInterpolated,
          }}
        />
      </View>
      <View style={[styles.row, { marginTop: spacing.sm }]}>
        {message ? (
          <Text
            style={[typography.bodySmall, { color: colors.textSecondary }]}
            numberOfLines={1}>
            {message}
          </Text>
        ) : (
          <View />
        )}
        {showPercent ? (
          <Text style={[typography.label, { color: colors.primary }]}>
            {clamped}%
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  track: {
    overflow: 'hidden',
    width: '100%',
  },
  wrapper: {
    width: '100%',
  },
});
