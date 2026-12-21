import {
  Activity,
  BookOpen,
  Calendar,
  Chrome,
  Cloud,
  Database,
  Dna,
  Figma,
  FileText,
  Flame,
  FlaskConical,
  Github,
  Gitlab,
  HardDrive,
  Kanban,
  Mail,
  MapPin,
  Send,
  Slack,
  Smartphone,
  Sparkles,
  Table2,
  Terminal,
  Trello,
  type LucideIcon,
} from 'lucide-react';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { brandMark } from './brand-marks';

const KNOWN_ICONS: Array<[RegExp, LucideIcon]> = [
  [/\bfigma\b/i, Figma],
  [/\bgithub\b/i, Github],
  [/\bgitlab\b/i, Gitlab],
  [/\bslack\b/i, Slack],
  [/\btrello\b/i, Trello],
  [/\bchrome\b/i, Chrome],
  [/\b(gmail|mail|email)\b/i, Mail],
  [/\b(calendar|gcal)\b/i, Calendar],
  [/\b(gdocs|google docs|notion|confluence|docs)\b/i, FileText],
  [/\b(gsheets|sheets|airtable)\b/i, Table2],
  [/\b(gdrive|google drive|drive)\b/i, HardDrive],
  [/\b(linear|jira|clickup|asana)\b/i, Kanban],
  [/\b(postman|insomnia)\b/i, Send],
  [/\b(arize|datadog|sentry|honeycomb|harness|grafana)\b/i, Activity],
  [/\b(cloudflare|netlify|vercel|aws|gcp)\b/i, Cloud],
  [/\b(postgres|supabase|databricks|bigquery|mysql|sqlite|mongo)\b/i, Database],
  [/\b(flutter|dart|android|ios|xcode|swift)\b/i, Smartphone],
  [/\b(firebase)\b/i, Flame],
  [/\b(chemistry|chem|rdkit|molecule)\b/i, FlaskConical],
  [/\b(genomics|biology|protein|alphafold|bio)\b/i, Dna],
  [/\b(literature|pubmed|arxiv|paper|scholar)\b/i, BookOpen],
  [/\b(maps|location|geo)\b/i, MapPin],
  [/\b(gemini|antigravity|ai|copilot|claude)\b/i, Sparkles],
  [/\b(terminal|shell|cli|bash)\b/i, Terminal],
];

function matchIcon(name: string): LucideIcon | null {
  for (const [pattern, Icon] of KNOWN_ICONS) {
    if (pattern.test(name)) return Icon;
  }
  return null;
}

interface Props {
  name: string;
  /** Data URL from the backend. Rendered only through <img>, so SVG scripts never run. */
  logo?: string;
  builtin?: boolean;
  size?: number;
}

/**
 * Uniform connector logo tile:
 * - Same tile surface (`bg-raised`) and `border border-hairline` across all connectors
 * - `rounded-[10px]` at directory sizes (36px+), `rounded-lg` for compact inspector sizes
 * - Transparent logos sit centred with 6px padding so every tile feels the same size
 */
export function ConnectorLogo({ name, logo, builtin, size = 28 }: Props) {
  const box = { width: size, height: size };
  const radius = size >= 34 ? 'rounded-[10px]' : 'rounded-lg';
  const tileBase = `inline-flex shrink-0 items-center justify-center overflow-hidden ${radius} border border-hairline bg-raised`;

  // A known app shows its own mark, the same on every screen, whatever logo its plugin ships
  const brand = builtin ? null : brandMark(name);
  if (brand) {
    const px = Math.round(size * 0.5);
    return (
      <span className={tileBase} style={{ ...box, color: brand.color ?? undefined }} aria-hidden>
        <svg viewBox="0 0 24 24" width={px} height={px} fill="currentColor" className={brand.color ? undefined : 'text-fg'}>
          <path d={brand.path} />
        </svg>
      </span>
    );
  }

  if (logo && logo.startsWith('data:image/')) {
    return (
      <span className={`${tileBase} ${size >= 34 ? 'p-[6px]' : 'p-1'}`} style={box}>
        <img src={logo} alt="" draggable={false} className="h-full w-full object-contain" />
      </span>
    );
  }

  if (builtin) {
    return (
      <span className={tileBase} style={box} aria-hidden>
        <CloudMascotAvatar bare size={Math.round(size * 0.72)} />
      </span>
    );
  }

  // Not a known brand: a quiet icon, so it sits calmly next to real logos instead of a random colour
  const MatchedIcon = matchIcon(name);
  if (MatchedIcon) {
    const iconPx = Math.round(size * 0.48);
    return (
      <span className={`${tileBase} text-fg-muted`} style={box} aria-hidden>
        <MatchedIcon style={{ width: iconPx, height: iconPx }} className="stroke-[1.75]" />
      </span>
    );
  }

  const letter = (name.trim().match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase();
  return (
    <span
      className={`${tileBase} ${size >= 34 ? 'text-sm' : 'text-xs'} font-semibold text-fg-muted`}
      style={box}
      aria-hidden
    >
      {letter}
    </span>
  );
}
