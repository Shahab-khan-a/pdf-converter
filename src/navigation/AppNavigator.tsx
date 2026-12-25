import React, { useEffect, useState } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { useAuth } from '../store/AppContext';
import { useTheme } from '../theme';
import type { RootStackParamList } from './types';

// Screens are implemented in src/screens/ (Stage 1). This navigator only
// wires them together with typed params; it contains no conversion logic.
import SplashScreen from '../screens/SplashScreen';
import AuthScreen from '../screens/AuthScreen';
import HomeScreen from '../screens/HomeScreen';
import FilePickerScreen from '../screens/FilePickerScreen';
import ConversionSettingsScreen from '../screens/ConversionSettingsScreen';
import ConversionProgressScreen from '../screens/ConversionProgressScreen';
import ConversionCompleteScreen from '../screens/ConversionCompleteScreen';
import HistoryScreen from '../screens/HistoryScreen';
import PremiumScreen from '../screens/PremiumScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AllToolsScreen from '../screens/AllToolsScreen';
import PdfEditorScreen from '../screens/PdfEditorScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

const SPLASH_DURATION_MS = 1800;

type SplashProps = NativeStackScreenProps<RootStackParamList, 'Splash'>;

/**
 * Splash route wrapper: after a short brand moment AND once Firebase Auth has
 * resolved any persisted session, route to Home if signed in or Auth otherwise.
 */
function SplashRoute({ navigation }: SplashProps): React.JSX.Element {
  const { user, authLoaded } = useAuth();
  const [minDelayDone, setMinDelayDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setMinDelayDone(true);
    }, SPLASH_DURATION_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!minDelayDone || !authLoaded) return;
    navigation.replace(user ? 'Home' : 'Auth');
  }, [minDelayDone, authLoaded, user, navigation]);

  return <SplashScreen navigation={navigation} />;
}

export default function AppNavigator(): React.JSX.Element {
  const { colors, typography } = useTheme();

  return (
    <Stack.Navigator
      initialRouteName="Splash"
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: {
          fontSize: typography.title.fontSize,
          fontWeight: typography.title.fontWeight,
        },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}>
      <Stack.Screen
        name="Splash"
        component={SplashRoute}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Auth"
        component={AuthScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Home"
        component={HomeScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="FilePicker"
        component={FilePickerScreen}
        options={{ title: 'Select file' }}
      />
      <Stack.Screen
        name="ConversionSettings"
        component={ConversionSettingsScreen}
        options={{ title: 'Conversion settings' }}
      />
      <Stack.Screen
        name="ConversionProgress"
        component={ConversionProgressScreen}
        options={{ title: 'Converting', gestureEnabled: false }}
      />
      <Stack.Screen
        name="ConversionComplete"
        component={ConversionCompleteScreen}
        options={{ title: 'Conversion complete', gestureEnabled: false }}
      />
      <Stack.Screen
        name="History"
        component={HistoryScreen}
        options={{ title: 'Conversion history' }}
      />
      <Stack.Screen
        name="Premium"
        component={PremiumScreen}
        options={{ title: 'Premium' }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: 'Settings' }}
      />
      <Stack.Screen
        name="AllTools"
        component={AllToolsScreen}
        options={{ title: 'All tools' }}
      />
      <Stack.Screen
        name="PdfEditor"
        component={PdfEditorScreen}
        options={{ title: 'Edit PDF' }}
      />
    </Stack.Navigator>
  );
}
