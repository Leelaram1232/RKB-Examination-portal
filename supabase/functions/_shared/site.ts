/** The portal's own address, for links in emails and for returning after a payment. */
const SITE = 'https://www.rkbexamination.online';
const trimSlash = (u: string) => u.trim().replace(/\/+$/, '');

/** PUBLIC_SITE_URL can change it. A setting that still has the old address is ignored. */
export function siteUrl(): string {
  const set = trimSlash(Deno.env.get('PUBLIC_SITE_URL') || '');
  return !set || /(\/\/|\.)rkbems\.site$|\.vercel\.app$/i.test(set) ? SITE : set;
}

/** Addresses a student may be sent back to after paying. */
export const returnOrigins = () => new Set([
  siteUrl(), SITE, SITE.replace('://www.', '://'),
  ...(Deno.env.get('ALLOWED_RETURN_ORIGINS') || '').split(',').map(trimSlash).filter(Boolean),
]);
