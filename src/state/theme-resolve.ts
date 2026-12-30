export type ThemeName = 'dark' | 'light';

export interface ThemeResolution {
  theme: ThemeName;
  followSystem: boolean;
}

export function readSavedTheme(storage: Pick<Storage, 'getItem'> | null): ThemeName | null {
  if (!storage) return null;
  try {
    const value = storage.getItem('token-goblin-theme') || storage.getItem('llm-cost-v4-theme');
    if (value === 'light' || value === 'dark') return value;
  } catch {
    return null;
  }
  return null;
}

export function readThemeParam(search: string, hash: string): ThemeName | null {
  const fromSearch = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('theme');
  const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const fromHash = hashQuery ? new URLSearchParams(hashQuery).get('theme') : null;
  const param = fromSearch || fromHash;
  return param === 'light' || param === 'dark' ? param : null;
}

/** URL theme wins and is not saved. A stored choice wins over the system. Otherwise follow the system. */
export function resolveTheme(input: {
  paramTheme: ThemeName | null;
  savedTheme: ThemeName | null;
  prefersDark: boolean;
}): ThemeResolution {
  if (input.paramTheme) return { theme: input.paramTheme, followSystem: false };
  if (input.savedTheme) return { theme: input.savedTheme, followSystem: false };
  return { theme: input.prefersDark ? 'dark' : 'light', followSystem: true };
}

export function themeChrome(theme: ThemeName): { colorScheme: string; themeColor: string } {
  if (theme === 'light') return { colorScheme: 'only light', themeColor: '#efeff3' };
  return { colorScheme: 'dark', themeColor: '#08080b' };
}
