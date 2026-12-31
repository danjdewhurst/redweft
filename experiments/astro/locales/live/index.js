import { i18n } from 'astro:config/client';
import { getRelativeLocaleUrl } from 'astro:i18n';

export function GET({ cookies, preferredLocale, url, redirect }) {
  const choice = cookies.get('NEXT_LOCALE')?.value.toLowerCase();
  const lang = i18n.locales.includes(choice) ? choice : preferredLocale ?? i18n.defaultLocale;
  const response = redirect(getRelativeLocaleUrl(lang, url.pathname) + url.search, 307);
  response.headers.set('Vary', 'Accept-Language, Cookie');
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
