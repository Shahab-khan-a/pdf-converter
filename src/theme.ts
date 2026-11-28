import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { SettingsContext } from './store/AppContext';

/**
 * Material 3 theme for PDF to Word – Smart Document Converter.
 * Clean, minimal, no gradients.
 * Primary: Word blue (#144A9C light / #205A9B dark).
 * Secondary: PDF red (#DB0001 light / #F79A94 dark).
 */

export interface ThemeColors {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondary: string;
  secondaryContainer: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  text: string;
  textSecondary: string;
  // Material 3 aliases used by screens (same values as text/border tokens)
  onSurface: string;
  onSurfaceVariant: string;
  onBackground: string;
  outline: string;
  errorContainer: string;
  border: string;
  error: string;
  success: string;
  warning: string;
}

export const lightColors: ThemeColors = {
  primary: '#144A9C',
  onPrimary: '#FFFFFF',
  primaryContainer: '#D6E4FF',
  onPrimaryContainer: '#082654',
  secondary: '#DB0001',
  secondaryContainer: '#FDE2E1',
  onSurface: '#202124',
  onSurfaceVariant: '#5F6368',
  onBackground: '#202124',
  outline: '#DADCE0',
  errorContainer: '#FCE8E6',
  background: '#F8F9FA',
  surface: '#FFFFFF',
  surfaceVariant: '#F1F3F4',
  text: '#202124',
  textSecondary: '#5F6368',
  border: '#DADCE0',
  error: '#B3261E',
  success: '#137333',
  warning: '#E37400',
};

export const darkColors: ThemeColors = {
  primary: '#205A9B',
  onPrimary: '#FFFFFF',
  primaryContainer: '#0E2E5C',
  onPrimaryContainer: '#D6E4FF',
  secondary: '#F79A94',
  secondaryContainer: '#5C1010',
  onSurface: '#E8EAED',
  onSurfaceVariant: '#9AA0A6',
  onBackground: '#E8EAED',
  outline: '#3C4043',
  errorContainer: '#5C2B29',
  background: '#121212',
  surface: '#1E1E1E',
  surfaceVariant: '#2D2D2D',
  text: '#E8EAED',
  textSecondary: '#9AA0A6',
  border: '#3C4043',
  error: '#F2B8B5',
  success: '#81C995',
  warning: '#FDD663',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

export const typography = {
  display: { fontSize: 32, fontWeight: '700' as const, lineHeight: 40 },
  headline: { fontSize: 24, fontWeight: '700' as const, lineHeight: 32 },
  title: { fontSize: 20, fontWeight: '600' as const, lineHeight: 28 },
  subtitle: { fontSize: 16, fontWeight: '600' as const, lineHeight: 24 },
  body: { fontSize: 16, fontWeight: '400' as const, lineHeight: 24 },
  bodySmall: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
} as const;

export const shadows = {
  small: {
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  medium: {
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  large: {
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
} as const;

export interface Theme {
  isDark: boolean;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  shadows: typeof shadows;
}

/**
 * Theme hook. Follows the system colour scheme via useColorScheme, unless
 * the user picked an explicit light/dark theme in Settings (theme: 'system'
 * follows the device). Safe to call outside a SettingsProvider: it falls
 * back to the provider's default settings ('system').
 */
export function useTheme(): Theme {
  const systemScheme = useColorScheme();
  const { settings } = useContext(SettingsContext);

  const resolvedScheme =
    settings.theme === 'system' ? systemScheme : settings.theme;
  const isDark = resolvedScheme === 'dark';

  return {
    isDark,
    colors: isDark ? darkColors : lightColors,
    spacing,
    radius,
    typography,
    shadows,
  };
}
