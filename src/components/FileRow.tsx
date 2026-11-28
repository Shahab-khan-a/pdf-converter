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

function iconForFile(file: PickedFile): React.ComponentProps<typeof Ionicons>['name'] {
  const mime = file.mimeType ?? '';
  const name = file.name.toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) {
    return 'document-text';
  }
  if (mime.startsWith('image/') || /\.(jpe?g|png)$/.test(name)) {
    return 'image';
  }
  if (mime.includes('word') || name.endsWith('.docx') || name.endsWith('.doc')) {
    return 'document';
  }
  if (mime.includes('excel') || name.endsWith('.xlsx') || name.endsWith('.xls')) {
    return 'grid';
  }
  if (
    mime.includes('presentation') ||
    name.endsWith('.pptx') ||
    name.endsWith('.ppt')
  ) {
    return 'easel';
  }
  return 'document-attach';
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

  const metaParts = [formatFileSize(file.size)];
  if (typeof file.pageCount === 'number') {
    metaParts.push(
      file.pageCount === 1 ? '1 page' : `${file.pageCount} pages`,
    );
  }
  if (file.mimeType) {
    metaParts.push(file.mimeType);
  }

  const content = (
    <View
      style={[
        styles.row,
        {
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          padding: spacing.md,
        },
        shadows.small,
      ]}>
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: colors.primaryContainer,
            borderRadius: radius.md,
          },
        ]}>
        <Ionicons
          name={iconForFile(file)}
          size={22}
          color={colors.onPrimaryContainer}
        />
      </View>
      <View style={styles.texts}>
        <Text
          style={[typography.label, { color: colors.text }]}
          numberOfLines={1}>
          {file.name}
        </Text>
        <Text
          style={[
            typography.caption,
            { color: colors.textSecondary, marginTop: spacing.xs },
          ]}
          numberOfLines={1}>
          {subtitle ?? metaParts.join('  •  ')}
        </Text>
      </View>
      {onShare ? (
        <Pressable onPress={onShare} accessibilityRole="button" accessibilityLabel={`Share ${file.name}`} hitSlop={8} style={styles.removeButton}>
          <Ionicons name="share-outline" size={22} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      {onRename ? (
        <Pressable onPress={onRename} accessibilityRole="button" accessibilityLabel={`Rename ${file.name}`} hitSlop={8} style={styles.removeButton}>
          <Ionicons name="pencil" size={20} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      {effectiveRemove ? (
        <Pressable
          onPress={effectiveRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${file.name}`}
          hitSlop={8}
          style={styles.removeButton}>
          <Ionicons name="close-circle" size={24} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );

  if (!effectivePress) {
    return content;
  }

  return (
    <Pressable
      onPress={effectivePress}
      accessibilityRole="button"
      accessibilityLabel={file.name}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconCircle: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  removeButton: {
    marginLeft: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  texts: {
    flex: 1,
    marginLeft: 12,
  },
});
