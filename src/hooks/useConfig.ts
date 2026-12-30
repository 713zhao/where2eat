import { useState } from 'react';
import { detectLanguage } from '../i18n';
import { DEFAULT_CONFIG, type RouletteConfig } from '../types';

// 2: 'mix' became the default. Before that 'nearest' was saved without anyone choosing it.
const VERSION = 2;
const STORAGE_KEY = 'where2eat.config.v1';

function loadConfig(): RouletteConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, language: detectLanguage() };
    const parsed = JSON.parse(raw);
    if (parsed.version !== VERSION && parsed.sortMode === 'nearest') delete parsed.sortMode;
    delete parsed.version;
    return {
      ...DEFAULT_CONFIG,
      language: detectLanguage(),
      ...parsed,
      placeTypes: { ...DEFAULT_CONFIG.placeTypes, ...parsed.placeTypes },
    };
  } catch {
    return { ...DEFAULT_CONFIG, language: detectLanguage() };
  }
}

export function useConfig() {
  const [config, setConfig] = useState<RouletteConfig>(loadConfig);

  const updateConfig = (next: RouletteConfig) => {
    setConfig(next);
    try {
      // Only a language that differs from the phone's is a choice; otherwise keep following the phone.
      const language = next.language === detectLanguage() ? undefined : next.language;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, language, version: VERSION }));
    } catch {
      // localStorage unavailable (private mode, quota) - config still works for this session
    }
  };

  return { config, updateConfig };
}
