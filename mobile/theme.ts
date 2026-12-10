import * as SecureStore from 'expo-secure-store';
import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

export const palettes = {
  light: {
    screen: '#f5f5f5', panel: '#ffffff', surface: '#eaeaea', selected: '#d6d6d6',
    accent: '#101010', accentSurface: '#e7e7e7', onAccent: '#ffffff',
    text: '#101010', muted: '#454545', border: '#bcbcbc',
    success: '#146c43', successSurface: '#e2f6eb', warning: '#865300', warningSurface: '#fff1ce',
    danger: '#a51f32', dangerSurface: '#ffeaed', unread: '#b91c2c',
    info: '#1755a6', infoSurface: '#e7f1ff',
    tabSurface: 'rgba(255,255,255,0.8)',
  },
  dark: {
    screen: '#000000', panel: '#090909', surface: '#141414', selected: '#282828',
    accent: '#ffffff', accentSurface: '#181818', onAccent: '#111111',
    text: '#ffffff', muted: '#cccccc', border: '#444444',
    success: '#86efac', successSurface: '#183225', warning: '#fbbf24', warningSurface: '#382c12',
    danger: '#fca5a5', dangerSurface: '#401f26', unread: '#b91c2c',
    info: '#93c5fd', infoSurface: '#162c49',
    tabSurface: 'rgba(9,9,9,0.84)',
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
