import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type {
  ConversionSettings,
  HistoryItem,
  PickedFile,
  ToolId,
} from '../types';

/**
 * Typed params for every screen in the native stack.
 * Screens receive exactly the data they need — no global mutable state
 * is used to pass files or settings between conversion steps.
 */
export type RootStackParamList = {
  Splash: undefined;
  Auth: undefined;
  Home: undefined;
  FilePicker: { tool: ToolId };
  ConversionSettings: { tool: ToolId; files: PickedFile[] };
  ConversionProgress: {
    tool: ToolId;
    files: PickedFile[];
    settings: ConversionSettings;
  };
  ConversionComplete: { tool?: string; result: HistoryItem; outputs?: HistoryItem[] };
  History: undefined;
  Premium: undefined;
  Settings: undefined;
  AllTools: undefined;
  PdfEditor: { file: PickedFile };
};

export type RootStackScreenProps<Screen extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, Screen>;
