import { useContext } from 'react';
import { useColorScheme } from 'react-native';

import { SettingsContext } from './store/AppContext';

/**
 * Material 3 theme for PDF to Word – Smart Document Converter.
 * Primary: Word blue (#144A9C light / #5B9BD5 dark).
 * Secondary: PDF red (#DB0001 light / #FF6B6B dark).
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
  primaryContainer: '#E8F0FE',
  onPrimaryContainer: '#0A2F5C',
  secondary: '#DB0001',
  secondaryContainer: '#FFEBEE',
  onSurface: '#1A1C1E',
  onSurfaceVariant: '#5F6368',
  onBackground: '#1A1C1E',
  outline: '#D1D5DB',
  errorContainer: '#FFEBEE',
  background: '#F5F7FA',
  surface: '#FFFFFF',
  surfaceVariant: '#EEF1F6',
  text: '#1A1C1E',
  textSecondary: '#5F6368',
  border: '#E2E5E9',
  error: '#DC2626',
  success: '#16A34A',
  warning: '#F59E0B',
};

export const darkColors: ThemeColors = {
  primary: '#5B9BD5',
  onPrimary: '#FFFFFF',
  primaryContainer: '#1A3A6B',
  onPrimaryContainer: '#BFDBFE',
  secondary: '#FF6B6B',
  secondaryContainer: '#3D1515',
  onSurface: '#E8EAED',
  onSurfaceVariant: '#9AA0A6',
  onBackground: '#E8EAED',
  outline: '#3C4043',
  errorContainer: '#5C2B29',
  background: '#0F1419',
  surface: '#1A2027',
  surfaceVariant: '#242D37',
  text: '#E8EAED',
  textSecondary: '#9AA0A6',
  border: '#3C4043',
  error: '#F87171',
  success: '#4ADE80',
  warning: '#FCD34D',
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
  sm: 10,
  md: 14,
  lg: 18,
  xl: 28,
  full: 999,
} as const;

export const typography = {
  display: { fontSize: 34, fontWeight: '800' as const, lineHeight: 42 },
  headline: { fontSize: 26, fontWeight: '700' as const, lineHeight: 34 },
  title: { fontSize: 20, fontWeight: '700' as const, lineHeight: 28 },
  subtitle: { fontSize: 17, fontWeight: '600' as const, lineHeight: 24 },
  body: { fontSize: 15, fontWeight: '400' as const, lineHeight: 22 },
  bodySmall: { fontSize: 13, fontWeight: '400' as const, lineHeight: 18 },
  label: { fontSize: 14, fontWeight: '700' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '500' as const, lineHeight: 16 },
} as const;

export const shadows = {
  small: {
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  medium: {
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  large: {
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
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
