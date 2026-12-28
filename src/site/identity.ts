/**
 * What makes a site recognisable: its tab icon, logo, title and the picture shown when a link is shared.
 * Every file is requested and must really be a picture. A logo that is not recognised is reported as not checked.
 */
import type { BrowserContext, Page } from "playwright-core";
import type { Findings } from "./findings.ts";

interface Logo { kind: "img" | "svg"; src: string; name: string; loaded: boolean; nw: number; nh: number; w: number; h: number; fit: string; href: string | null }
interface Head { title: string; h1: number; icons: string[]; touch: string[]; manifest: string | null; share: string | null; shareUrl: string | null; logos: Logo[] }

const READ = `(() => {
  const all = (q) => [...document.querySelectorAll(q)], href = (q) => all(q).map((l) => l.href).filter(Boolean);
  const named = /(^|[^a-z])(logo|brand|wordmark)([^a-z]|$)/i;
  const words = (e) => [e.id, e.getAttribute("class"), e.getAttribute("alt"), e.getAttribute("aria-label"), e.getAttribute("src")?.split("/").pop()].filter(Boolean).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  const logos = all("header img, header svg, nav img, nav svg, [role=banner] img, [role=banner] svg").filter((e) => {
    const box = e.getBoundingClientRect(); if (box.width < 12 || box.height < 12 || getComputedStyle(e).visibility === "hidden") return false;
    const link = e.closest("a");
    return named.test(words(e)) || (link && (named.test(words(link)) || new URL(link.href, location.href).pathname === "/") && link.querySelectorAll("img,svg").length === 1);
  }).slice(0, 3).map((e) => { const box = e.getBoundingClientRect(), img = e.tagName === "IMG", link = e.closest("a"); return {
    kind: img ? "img" : "svg", src: img ? e.currentSrc || e.src : "", name: e.getAttribute("alt") || e.getAttribute("aria-label") || e.id || "", loaded: !img || (e.complete && e.naturalWidth > 0),
    nw: img ? e.naturalWidth : 0, nh: img ? e.naturalHeight : 0, w: Math.round(box.width), h: Math.round(box.height), fit: getComputedStyle(e).objectFit, href: link ? link.href : null }; });
  const share = document.querySelector('meta[property="og:image"],meta[name="og:image"]')?.getAttribute("content")?.trim() || null;
  return { title: document.title.trim(), h1: all("h1").length, icons: href('link[rel~="icon" i]'), touch: href('link[rel~="apple-touch-icon" i]'), manifest: href('link[rel~="manifest" i]')[0] ?? null,
    share, shareUrl: share ? (() => { try { return new URL(share, location.href).href; } catch { return null; } })() : null, logos };
})()`;

const STARTER = /^(vite( \+ .+)?|react app|document|untitled( document| page)?|create next app|new tab|home ?page|index|title|webpack app|angular app|svelte app|nuxt app|astro)$/i;
const vector = (src: string) => /\.svg(?:[?#]|$)|^data:image\/svg/i.test(src);

/** The picture format of these bytes, or null. A page that answers 200 for a missing icon is found this way. */
export function pictureKind(b: Buffer): string | null {
  const hex = b.subarray(0, 4).toString("hex"), text = b.subarray(0, 600).toString("utf8");
  if (hex === "89504e47") return "png"; if (hex.startsWith("ffd8ff")) return "jpeg"; if (hex === "47494638") return "gif"; if (hex === "00000100") return "ico";
  if (text.startsWith("RIFF") && b.subarray(8, 12).toString() === "WEBP") return "webp"; if (b.subarray(4, 12).toString().startsWith("ftypavi")) return "avif";
  if (text.startsWith("BM")) return "bmp";
  return /<svg[\s>]/i.test(text) && !/<html[\s>]/i.test(text) ? "svg" : null;
}

export interface IdentityOptions { page: Page; context: BrowserContext; page_id: string; findings: Findings; /** Icons and sharing belong to the whole site, so only its first page is asked. */ first: boolean; local: boolean; limit: (text: string) => void }

export async function identity({ page, context, page_id, findings, first, local, limit }: IdentityOptions) {
  const h = await page.evaluate(READ) as Head, here = page.url();
  const add = (key: string, severity: "problem" | "warning" | "note", title: string, impact: string, fix: string, evidence: string[]) => findings.add({ key, category: "content", severity, title, impact, fix, page_id, evidence });
  /** null when the file is a picture, otherwise what is wrong with it. */
  const wrong = async (url: string): Promise<string | null> => {
    if (/^data:image\//i.test(url)) return null;
    try {
      const r = await context.request.get(url, { timeout: 8000, maxRedirects: 5 });
      if (r.status() >= 400) return `status ${r.status()}`;
      const body = await r.body();
      return pictureKind(body) ? null : `it answers, but with ${r.headers()["content-type"] ?? "an unknown type"} and not with a picture`;
    } catch (e) { return (e as Error).message.split("\n")[0]!.replace(/^apiRequestContext\.get: /, ""); }
  };

  if (!h.title) add("no title", "problem", "The page has no title", "The browser tab and the search result show an address in place of a name.", "Add a <title> that names the page and the site.", [here]);
  else if (STARTER.test(h.title)) add("starter title", "warning", `The page still has a starter title: ${h.title}`, "Visitors and search engines cannot tell what the site is.", "Replace it with the name of the page and the site.", [`<title>${h.title}</title>`]);
  if (!h.h1) add("no h1", "note", "The page has no main heading", "Screen reader users and search engines do not find what the page is about.", "Mark the main heading as <h1>.", [here]);

  for (const l of h.logos) {
    const what = `${l.name || "logo"}: ${l.src || "inline SVG"}`;
    if (!l.loaded) { add(`logo ${l.src}`, "problem", "The logo does not load", "Visitors see a broken picture in the most visible place.", "Correct the address of the logo or restore the file.", [what]); continue; }
    if (l.kind === "img" && l.nw && l.nh) {
      const change = (l.w / l.h) / (l.nw / l.nh);
      if (l.fit === "fill" && l.h >= 16 && (change > 1.06 || change < 0.94)) add(`stretched ${l.src}`, "warning", "The logo is stretched", "The brand looks careless, and text in the logo is harder to read.", "Set only the width or only the height, or use object-fit: contain.", [`${what}: the file is ${l.nw}×${l.nh}, shown at ${l.w}×${l.h}`]);
      if (!vector(l.src) && l.nw < l.w * 0.95) add(`blurry ${l.src}`, "warning", "The logo is smaller than the space it fills", "The browser enlarges it, so it looks blurred.", `Use an SVG, or a file at least ${l.w * 2} pixels wide.`, [`${what}: the file is ${l.nw} pixels wide, shown at ${l.w}`]);
    }
  }
  if (!first) return;
  if (!h.logos.length) limit("No logo was recognised in the page header, so the logo was not checked");

  const icons = [...new Set(h.icons)].slice(0, 6), bad = (await Promise.all(icons.map(async (u) => [u, await wrong(u)] as const))).filter((x) => x[1]);
  if (icons.length) { if (bad.length) add("icon", bad.length === icons.length ? "problem" : "warning", "The browser tab icon does not load", "The tab and bookmarks show a blank icon.", "Correct the address in <link rel=\"icon\"> or restore the file.", bad.map(([u, why]) => `${u}: ${why}`)); }
  else { const standard = new URL("/favicon.ico", here).href, why = await wrong(standard); if (why) add("icon", "warning", "The site has no browser tab icon", "People cannot find the tab among others, and bookmarks look unfinished.", "Add <link rel=\"icon\" href=\"/favicon.svg\"> and the file.", [`No <link rel="icon">, and ${standard}: ${why}`]); }
  if ([...icons, ...h.logos.map((l) => l.src)].some((u) => /\/(vite|react|next|vercel)\.svg(?:[?#]|$)/i.test(u))) add("starter icon", "note", "The site uses the picture of its starter template", "It shows the tool that built the site and not your brand.", "Replace it with your own icon.", icons);
  for (const u of h.touch.slice(0, 2)) { const why = await wrong(u); if (why) add("touch icon", "warning", "The icon for the phone home screen does not load", "A saved shortcut shows a blank or generic icon.", "Correct the address in <link rel=\"apple-touch-icon\"> or restore the file.", [`${u}: ${why}`]); }
  if (h.manifest) {
    try {
      const r = await context.request.get(h.manifest, { timeout: 8000 });
      if (r.status() >= 400) throw new Error(`status ${r.status()}`);
      const icons = ((JSON.parse(await r.text()) as { icons?: { src?: string }[] }).icons ?? []).flatMap((i) => (i?.src ? [new URL(i.src, r.url()).href] : [])).slice(0, 6);
      const missing = (await Promise.all(icons.map(async (u) => [u, await wrong(u)] as const))).filter((x) => x[1]);
      if (missing.length) add("manifest icons", "warning", "An icon named in the web app manifest does not load", "The installed app has no proper icon.", "Correct the icon addresses in the manifest.", missing.map(([u, why]) => `${u}: ${why}`));
    } catch (e) { add("manifest", "warning", "The web app manifest cannot be read", "Browsers do not offer to install the site.", "Correct its address and make it valid JSON.", [`${h.manifest}: ${(e as Error).message.split("\n")[0]}`]); }
  }
  // Nobody shares an address of a developer's own computer.
  if (local) return;
  if (!h.share) add("share", "note", "Shared links have no picture", "A link in WhatsApp, LinkedIn or Slack shows plain text.", "Add <meta property=\"og:image\"> with the full address of a 1200×630 picture.", [here]);
  else {
    if (!/^https?:\/\//i.test(h.share)) add("share address", "warning", "The picture for shared links has no full address", "Most apps need the whole address and show no picture.", "Write the address with https:// and the domain.", [`og:image is "${h.share.slice(0, 200)}"`]);
    const why = h.shareUrl ? await wrong(h.shareUrl) : "it is not a valid address";
    if (why) add("share", "warning", "The picture for shared links does not load", "A shared link shows plain text.", "Correct the address in og:image or restore the file.", [`${h.share.slice(0, 200)}: ${why}`]);
  }
}
