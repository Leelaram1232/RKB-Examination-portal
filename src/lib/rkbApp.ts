/** The RKB app's website, where app students start their exams and see their results. */
export const RKB_APP_URL = (import.meta.env.VITE_RKB_APP_URL as string | undefined) || 'https://www.rkbtejacoachingcenter.online';
const APP_SITES = [RKB_APP_URL, 'https://rkbtejacoachingcenter.online', 'https://rkbtejacoachingcenter.vercel.app'];

/** The app address the student came from: they are signed in on that one only. */
export function appSiteFrom(referrer: string): string {
  try {
    const { origin } = new URL(referrer);
    return APP_SITES.includes(origin) ? origin : RKB_APP_URL;
  } catch {
    return RKB_APP_URL;
  }
}
