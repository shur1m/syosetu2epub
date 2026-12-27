import { ThemeMode } from '../../shared/types';
import { TranslationKey } from '../i18n/translations';

export interface AppThemeOption {
  id: ThemeMode;
  labelKey: TranslationKey;
  swatches: [string, string, string, string]; // [canvas, sidebar, primary, kobo]
  isDark: boolean;
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'system',
    labelKey: 'settings.themeSystem',
    swatches: ['#f5f1e8', '#151412', '#274c77', '#5bb084'],
    isDark: false,
  },
  {
    id: 'light',
    labelKey: 'settings.themeLight',
    swatches: ['#f5f1e8', '#ece6da', '#274c77', '#2c6b4e'],
    isDark: false,
  },
  {
    id: 'dark',
    labelKey: 'settings.themeDark',
    swatches: ['#151412', '#1c1b18', '#6b9bd2', '#5bb084'],
    isDark: true,
  },
  {
    id: 'eink',
    labelKey: 'settings.themeEink',
    swatches: ['#f7f7f5', '#ededeb', '#1c1c1a', '#1f6f50'],
    isDark: false,
  },
  {
    id: 'matcha',
    labelKey: 'settings.themeMatcha',
    swatches: ['#f1f4ec', '#e5ebe0', '#2d5a43', '#3e7a57'],
    isDark: false,
  },
  {
    id: 'aizome',
    labelKey: 'settings.themeAizome',
    swatches: ['#0f1520', '#151d2b', '#d9a441', '#4db696'],
    isDark: true,
  },
  {
    id: 'sakura',
    labelKey: 'settings.themeSakura',
    swatches: ['#faf4f2', '#f1e6e3', '#7d354c', '#366b59'],
    isDark: false,
  },
];
