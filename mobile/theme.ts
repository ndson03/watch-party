import * as SecureStore from 'expo-secure-store';
import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

export const palettes = {
  light: {
    screen: '#f5f5f5', panel: '#ffffff', popup: '#eeeeee', surface: '#e0e0e0', selected: '#cccccc',
    accent: '#202020', accentSurface: '#e7e7e7', onAccent: '#ffffff',
    brand: '#202024', brandSurface: '#eeeeee', onBrand: '#ffffff', actionAccent: '#6545a6',
    loading: '#404040',
    text: '#171717', muted: '#626262', border: '#c7c7c7',
    success: '#146c43', successSurface: '#e2f6eb', warning: '#865300', warningSurface: '#fff1ce',
    danger: '#a51f32', dangerSurface: '#ffeaed', unread: '#b91c2c',
    info: '#1755a6', infoSurface: '#e7f1ff',
    tabSurface: '#ffffff',
    chatOwnBubble: '#6040aa', chatOtherBubble: '#e8e8ed', chatOnOwnBubble: '#ffffff',
    chatSendFill: '#5045c7', chatOnSend: '#ffffff', chatReactionFill: '#e8e8e8', chatReactionSelected: '#d4d4d4',
  },
  dark: {
    screen: '#080808', panel: '#121212', popup: '#1d1d1d', surface: '#2a2a2a', selected: '#404040',
    accent: '#f2f2f2', accentSurface: '#303030', onAccent: '#111111',
    brand: '#ededf0', brandSurface: '#303030', onBrand: '#18181a', actionAccent: '#c2a8f7',
    loading: '#ffffff',
    text: '#f4f4f4', muted: '#b2b2b2', border: '#454545',
    success: '#86efac', successSurface: '#183225', warning: '#fbbf24', warningSurface: '#382c12',
    danger: '#fca5a5', dangerSurface: '#401f26', unread: '#b91c2c',
    info: '#93c5fd', infoSurface: '#162c49',
    tabSurface: '#1c1c1e',
    chatOwnBubble: '#6c45bd', chatOtherBubble: '#29292e', chatOnOwnBubble: '#ffffff',
    chatSendFill: '#584bd6', chatOnSend: '#ffffff', chatReactionFill: '#303030', chatReactionSelected: '#454545',
  },
};

export type ThemeMode = keyof typeof palettes;
export type ThemeColors = (typeof palettes)[ThemeMode];
const storageKey = 'watch-party-theme';
const ThemeContext = createContext({
  mode: 'dark' as ThemeMode,
  colors: palettes.dark,
  setMode: (_mode: ThemeMode) => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, updateMode] = useState<ThemeMode>('dark');
  const chosen = useRef(false);
  const pendingWrite = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    async function restore() {
      const saved = Platform.OS === 'web'
        ? globalThis.localStorage?.getItem(storageKey)
        : await SecureStore.getItemAsync(storageKey);
      if (active && !chosen.current && (saved === 'light' || saved === 'dark')) updateMode(saved);
    }
    void restore().catch(() => {});
    return () => { active = false; };
  }, []);

  function setMode(next: ThemeMode) {
    chosen.current = true;
    updateMode(next);
    pendingWrite.current = pendingWrite.current.then(async () => {
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(storageKey, next);
      else await SecureStore.setItemAsync(storageKey, next);
    }).catch(() => {});
  }

  return createElement(ThemeContext.Provider, { value: { mode, colors: palettes[mode], setMode } }, children);
}

export function useTheme() {
  return useContext(ThemeContext);
}
