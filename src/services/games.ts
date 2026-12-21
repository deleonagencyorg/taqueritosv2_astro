import type { Locale } from '../i18n/i18n';
import type { LegacyMenuItem } from './api/navigation';
import esGames from '../locales/es/games.json';
import enGames from '../locales/en/games.json';

export interface NavGameItem {
  name: string;
  href: string;
}

export function getNavGames(menuItems: LegacyMenuItem[], locale: Locale): NavGameItem[] {
  const cmsGames = menuItems.find((item) => item.id === 'games' || item.href === '#games')?.submenu ?? [];
  if (cmsGames.length > 0) {
    return cmsGames.map((game) => ({ name: game.text, href: game.href }));
  }

  const data = locale === 'es' ? esGames : enGames;
  return (data.games ?? []).map((game) => ({
    name: game.titulo,
    href: game.enlace,
  }));
}
