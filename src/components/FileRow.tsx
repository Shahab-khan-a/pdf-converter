import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { formatFileSize, type PickedFile } from '../types';

export interface FileRowProps {
  file: PickedFile;
  subtitle?: string;
  onPress?: () => void;
  onOpen?: () => void;
  onShare?: () => void;
  onDelete?: () => void;
  onRename?: () => void;
  /** When set, shows a remove (×) button that calls this handler. */
  onRemove?: () => void;
}

function fileVisual(file?: Partial<PickedFile> | null): {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  isPdf: boolean;
} {
  const mime = (file?.mimeType ?? '').toLowerCase();
  const name = (file?.name ?? '').toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) {
    return { icon: 'document-text', isPdf: true };
  }
  if (mime.startsWith('image/') || /\.(jpe?g|png)$/.test(name)) {
    return { icon: 'image', isPdf: false };
  }
  if (mime.includes('word') || name.endsWith('.docx') || name.endsWith('.doc')) {
    return { icon: 'document', isPdf: false };
  }
  if (mime.includes('excel') || name.endsWith('.xlsx') || name.endsWith('.xls')) {
    return { icon: 'grid', isPdf: false };
  }
  if (
    mime.includes('presentation') ||
    name.endsWith('.pptx') ||
    name.endsWith('.ppt')
  ) {
    return { icon: 'easel', isPdf: false };
  }
  return { icon: 'document-attach', isPdf: false };
}

/**
 * One picked file: icon, name, size and PDF page count when known.
 * Tapping opens/previews only when onPress is supplied; removing only
 * when onRemove is supplied — no dead buttons.
 */
export default function FileRow({
  file,
  subtitle,
  onPress,
  onOpen,
  onShare,
  onDelete,
  onRename,
  onRemove,
}: FileRowProps): React.JSX.Element {
  const effectivePress = onPress ?? onOpen;
  const effectiveRemove = onRemove ?? onDelete;
  const { colors, radius, spacing, typography, shadows } = useTheme();
  const { icon, isPdf } = fileVisual(file);
  const fileName = file?.name?.trim() || 'Untitled file';
  const badgeBg = isPdf ? colors.secondaryContainer : colors.primaryContainer;
  const badgeColor = isPdf ? colors.secondary : colors.primary;

  const metaParts = [formatFileSize(file?.size ?? 0)];
  if (typeof file?.pageCount === 'number') {
    metaParts.push(
      file.pageCount === 1 ? '1 page' : `${file.pageCount} pages`,
    );
  }
  if (file?.mimeType) {
    metaParts.push(file.mimeType);
  }

  const mainContent = (
    <>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: badgeBg,
            borderRadius: radius.sm,
          },
        ]}>
        <Ionicons name={icon} size={22} color={badgeColor} />
      </View>
      <View style={styles.texts}>
        <Text
          style={[typography.label, { color: colors.text }]}
          numberOfLines={1}>
          {fileName}
        </Text>
        <Text
          style={[
            typography.caption,
            { color: colors.textSecondary, marginTop: 2 },
          ]}
          numberOfLines={1}>
          {subtitle ?? metaParts.join('  •  ')}
        </Text>
      </View>
    </>
  );

  const mainPadding = {
    paddingLeft: spacing.md,
    paddingVertical: spacing.md,
  };

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radius.md,
          paddingRight: spacing.md,
        },
        shadows.small,
      ]}>
      {effectivePress ? (
        <Pressable
          onPress={effectivePress}
          accessibilityRole="button"
          accessibilityLabel={fileName}
          style={({ pressed }) => [
            styles.mainPress,
            mainPadding,
            { opacity: pressed ? 0.9 : 1 },
          ]}>
          {mainContent}
        </Pressable>
      ) : (
        <View style={[styles.mainPress, mainPadding]}>{mainContent}</View>
      )}
      {onShare ? (
        <Pressable
          onPress={onShare}
          accessibilityRole="button"
          accessibilityLabel={`Share ${fileName}`}
          hitSlop={8}
          style={[styles.actionBtn, { backgroundColor: colors.surfaceVariant }]}>
          <Ionicons name="share-outline" size={18} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      {onRename ? (
        <Pressable
          onPress={onRename}
          accessibilityRole="button"
          accessibilityLabel={`Rename ${fileName}`}
          hitSlop={8}
          style={[styles.actionBtn, { backgroundColor: colors.surfaceVariant }]}>
          <Ionicons name="pencil" size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      {effectiveRemove ? (
        <Pressable
          onPress={effectiveRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${fileName}`}
          hitSlop={8}
          style={[styles.actionBtn, { backgroundColor: colors.errorContainer }]}>
          <Ionicons name="close" size={18} color={colors.error} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  actionBtn: {
    alignItems: 'center',
    borderRadius: 10,
    height: 34,
    justifyContent: 'center',
    marginLeft: 8,
    width: 34,
  },
  iconCircle: {
    alignItems: 'center',
    height: 46,
    justifyContent: 'center',
    width: 46,
  },
  mainPress: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    minWidth: 0,
  },
  row: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 8,
  },
  texts: {
    flex: 1,
    marginLeft: 12,
  },
});
