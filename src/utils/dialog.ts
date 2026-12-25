/**
 * dialog.ts — cross-platform alert & confirm dialogs.
 *
 * On React Native Web (`react-native-web@0.19`), `Alert.alert` is an empty no-op,
 * which silently breaks confirmation dialogs (Clear All, Delete) and error messages.
 * These helpers delegate to `Alert.alert` on native and `window.alert` /
 * `window.confirm` on web so every action gives real feedback on every platform.
 */
import { Alert, Platform } from 'react-native';

export function showAlert(title: string, message?: string): void {
  if (Platform.OS === 'web') {
    const text = message ? `${title}\n\n${message}` : title;
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(text);
    } else {
      console.warn('[Alert]', text);
    }
    return;
  }
  Alert.alert(title, message);
}

export function showConfirm(
  title: string,
  message: string,
  options?: { confirmText?: string; cancelText?: string; destructive?: boolean },
): Promise<boolean> {
  const confirmText = options?.confirmText ?? 'OK';
  const cancelText = options?.cancelText ?? 'Cancel';
  const destructive = options?.destructive ?? false;

  if (Platform.OS === 'web') {
    const text = message ? `${title}\n\n${message}` : title;
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      return Promise.resolve(window.confirm(text));
    }
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Alert.alert(
      title,
      message,
      [
        { text: cancelText, style: 'cancel', onPress: () => finish(false) },
        {
          text: confirmText,
          style: destructive ? 'destructive' : 'default',
          onPress: () => finish(true),
        },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}
