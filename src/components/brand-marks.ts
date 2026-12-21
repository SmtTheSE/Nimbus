/**
 * Real brand marks for the apps bots connect to, so a connector reads at a glance like it does in the
 * app itself. From Simple Icons (CC0); named imports keep only these in the build.
 */
import {
  siAirtable, siAnthropic, siArxiv, siAsana, siAuth0, siBitbucket, siCalendly, siClickup, siCloudflare, siConfluence,
  siDatabricks, siDatadog, siDart, siDiscord, siDocker, siDropbox, siFigma, siFirebase, siFlutter, siGithub, siGitlab,
  siGmail, siGoogleanalytics, siGooglebigquery, siGooglecalendar, siGooglechat, siGooglechrome, siGooglecloud,
  siGoogledocs, siGoogledrive, siGooglegemini, siGooglemaps, siGooglesheets, siGoogleslides, siGrafana, siHubspot,
  siHuggingface, siIntercom, siJira, siLinear, siMailchimp, siMiro, siMixpanel, siMongodb, siMysql, siNetlify, siNotion,
  siNpm, siObsidian, siPaypal, siPostgresql, siPosthog, siPostman, siPubmed, siQuickbooks, siSentry, siShopify,
  siSnowflake, siSpotify, siSqlite, siStripe, siSupabase, siTelegram, siTerraform, siTodoist, siTrello, siVercel,
  siWhatsapp, siX, siXero, siYoutube, siZapier, siZendesk, siZoom,
} from 'simple-icons';

export interface BrandMark {
  title: string;
  path: string;
  /** Brand colour; null for marks that are black or white, which follow the text colour instead. */
  color: string | null;
}

const mark = (i: { title: string; path: string; hex: string }): BrandMark => {
  const n = parseInt(i.hex, 16);
  const light = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  return { title: i.title, path: i.path, color: light < 40 || light > 235 ? null : `#${i.hex}` };
};

/** Most specific first: "Google Docs" before "Google", "GitHub" before "Git". */
const BRANDS: Array<[RegExp, { title: string; path: string; hex: string }]> = [
  [/\bfigma\b/i, siFigma],
  [/\bgithub\b|githubcopilot/i, siGithub],
  [/\bgitlab\b/i, siGitlab],
  [/\bbitbucket\b/i, siBitbucket],
  [/\bnotion\b/i, siNotion],
  [/\bsupabase\b/i, siSupabase],
  [/\bpostman\b/i, siPostman],
  [/\b(gmail|google mail)\b/i, siGmail],
  [/\b(gcalendar|google calendar|gcal)\b/i, siGooglecalendar],
  [/\b(gdrive|google drive)\b/i, siGoogledrive],
  [/\b(gdocs|google docs)\b/i, siGoogledocs],
  [/\b(gsheets|google sheets)\b/i, siGooglesheets],
  [/\b(gslides|google slides)\b/i, siGoogleslides],
  [/\bgoogle chat\b/i, siGooglechat],
  [/\b(google maps|gmaps)\b/i, siGooglemaps],
  [/\b(google analytics|ga4)\b/i, siGoogleanalytics],
  [/\bbigquery\b/i, siGooglebigquery],
  [/\b(gcp|google cloud)\b/i, siGooglecloud],
  [/\bgemini\b/i, siGooglegemini],
  [/\bchrome\b/i, siGooglechrome],
  [/\blinear\b/i, siLinear],
  [/\bjira\b/i, siJira],
  [/\bconfluence\b/i, siConfluence],
  [/\btrello\b/i, siTrello],
  [/\basana\b/i, siAsana],
  [/\bclickup\b/i, siClickup],
  [/\bvercel\b/i, siVercel],
  [/\bnetlify\b/i, siNetlify],
  [/\bcloudflare\b/i, siCloudflare],
  [/\bfirebase\b/i, siFirebase],
  [/\bstripe\b/i, siStripe],
  [/\bpaypal\b/i, siPaypal],
  [/\bflutter\b/i, siFlutter],
  [/\bdart\b/i, siDart],
  [/\bairtable\b/i, siAirtable],
  [/\bsentry\b/i, siSentry],
  [/\bdatadog\b/i, siDatadog],
  [/\bgrafana\b/i, siGrafana],
  [/\b(postgres|postgresql)\b/i, siPostgresql],
  [/\bmongo(db)?\b/i, siMongodb],
  [/\bmysql\b/i, siMysql],
  [/\bsqlite\b/i, siSqlite],
  [/\bdatabricks\b/i, siDatabricks],
  [/\bsnowflake\b/i, siSnowflake],
  [/\bhubspot\b/i, siHubspot],
  [/\bshopify\b/i, siShopify],
  [/\bzoom\b/i, siZoom],
  [/\bdiscord\b/i, siDiscord],
  [/\btelegram\b/i, siTelegram],
  [/\bwhatsapp\b/i, siWhatsapp],
  [/\bdropbox\b/i, siDropbox],
  [/\bmiro\b/i, siMiro],
  [/\byoutube\b/i, siYoutube],
  [/\b(twitter|x\.com)\b|^x$/i, siX],
  [/\bspotify\b/i, siSpotify],
  [/\btodoist\b/i, siTodoist],
  [/\bobsidian\b/i, siObsidian],
  [/\bzapier\b/i, siZapier],
  [/\bquickbooks\b/i, siQuickbooks],
  [/\bxero\b/i, siXero],
  [/\bintercom\b/i, siIntercom],
  [/\bzendesk\b/i, siZendesk],
  [/\bcalendly\b/i, siCalendly],
  [/\bmailchimp\b/i, siMailchimp],
  [/\bmixpanel\b/i, siMixpanel],
  [/\bposthog\b/i, siPosthog],
  [/\bdocker\b/i, siDocker],
  [/\bterraform\b/i, siTerraform],
  [/\bhugging ?face\b/i, siHuggingface],
  [/\bnpm\b/i, siNpm],
  [/\bauth0\b/i, siAuth0],
  [/\b(arxiv)\b/i, siArxiv],
  [/\bpubmed\b/i, siPubmed],
  [/\b(anthropic|claude)\b/i, siAnthropic],
];

const cache = new Map<string, BrandMark | null>();

/** The brand mark for a connector or app name, or null when it is not a known brand. */
export function brandMark(name: string): BrandMark | null {
  const key = name.trim();
  if (!cache.has(key)) {
    const hit = BRANDS.find(([re]) => re.test(key))?.[1];
    cache.set(key, hit ? mark(hit) : null);
  }
  return cache.get(key) ?? null;
}
