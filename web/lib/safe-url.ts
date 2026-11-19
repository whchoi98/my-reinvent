/**
 * Addresses that come from the data files, checked before they become links or images. React and the
 * content security policy already refuse script addresses; these checks make the trust boundary explicit.
 */

/** Where What's New announcements live. */
export const AWS_HOSTS = ["aws.amazon.com"];
/** Where the map links lead. */
export const MAP_HOSTS = ["www.google.com"];
/** Where the session videos live. */
export const YOUTUBE_HOSTS = ["www.youtube.com", "youtu.be"];

/** The address when it is https on one of the hosts (or a subdomain of one), otherwise null. */
export function outsideHref(url: string, hosts: string[]): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  return hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? url : null;
}

const PLAIN_PATH = /^\/[A-Za-z0-9/_.-]*$/;

/** The path when it is a plain same-origin path under the prefix, without "..", otherwise null. */
export function insidePath(path: string, prefix: string): string | null {
  if (!PLAIN_PATH.test(path) || !path.startsWith(prefix) || path.includes("..") || path.startsWith("//")) return null;
  return path;
}

const AWS_LINK_HOSTS = ["aws.amazon.com", "docs.aws.amazon.com"];

/** The address when it is a plain https link to exactly aws.amazon.com or docs.aws.amazon.com, otherwise null. */
export function awsHref(href: string | undefined): string | null {
  if (!href || !href.startsWith("https://") || /[\s\\\u0000-\u001f]/.test(href)) return null;
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
  return AWS_LINK_HOSTS.includes(parsed.hostname) ? parsed.href : null;
}
