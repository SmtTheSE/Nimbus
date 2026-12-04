/**
 * Catches a request that needs an app connection (Gmail, Sheets, Slack…) the person has not connected,
 * so Nimbus answers with a plain sentence and a link to connect it instead of a failed turn.
 * Pure: the orchestrator passes the names of what is connected.
 */

export interface ConnectorService {
  id: string;
  label: string;
  /** The request is about this service. */
  asks: RegExp;
  /** A connected server or integration (name, id or URL) that covers it. */
  covers: RegExp;
}

export const CONNECTOR_SERVICES: ConnectorService[] = [
  { id: 'gmail', label: 'Gmail', asks: /\b(e-?mails?|gmail|inbox|mailbox)\b/i, covers: /gmail|google.?mail|outlook|\bmail\b/i },
  { id: 'gsheets', label: 'Google Sheets', asks: /\b(spreadsheets?|google sheets?|gsheets?|excel)\b/i, covers: /sheets?|excel/i },
  { id: 'gdocs', label: 'Google Docs', asks: /\b(google docs?|gdocs?)\b/i, covers: /\bdocs?\b|gdocs/i },
  { id: 'gcalendar', label: 'Google Calendar', asks: /\b(calendar|meeting invites?|schedule (a|an|the) (meeting|call|event))\b/i, covers: /calendar/i },
  { id: 'gdrive', label: 'Google Drive', asks: /\b(google drive|gdrive)\b/i, covers: /drive/i },
  { id: 'slack', label: 'Slack', asks: /\bslack\b/i, covers: /slack/i },
  { id: 'notion', label: 'Notion', asks: /\bnotion\b/i, covers: /notion/i },
  { id: 'figma', label: 'Figma', asks: /\bfigma\b/i, covers: /figma/i },
  { id: 'github', label: 'GitHub', asks: /\b(github|pull requests?|\bPRs?\b)\b/i, covers: /github/i },
  { id: 'linear', label: 'Linear', asks: /\blinear (issues?|tickets?|board)\b/i, covers: /linear/i },
  { id: 'jira', label: 'Jira', asks: /\bjira\b/i, covers: /jira|atlassian/i },
  { id: 'supabase', label: 'Supabase', asks: /\bsupabase\b/i, covers: /supabase/i },
];

/** Asking Nimbus to do something, not asking what a thing is. */
const DOES = /\b(write|send|draft|reply|respond|read|check|open|create|make|build|start|update|edit|fill|add|put|log|schedule|book|find|search|show|list|summari[sz]e|post|share|move|delete|organi[sz]e|clean|sort|track|export|import|pull|fetch|get)\b/i;
/** "What is a spreadsheet?" or "how do I…" is a question to answer, not a job to do. */
const QUESTION = /^\s*(what|who|why|how|explain|define|tell me about)\b/i;

export interface ConnectorHint {
  service: ConnectorService;
  /** Opens the connect screen in Nimbus. */
  link: string;
  reply: string;
}

export function connectLink(serviceId: string): string {
  return `nimbus://connect/${encodeURIComponent(serviceId)}`;
}

/**
 * The first service the prompt needs that nothing connected covers, or null. `connected` is every
 * connected server or integration name, id and URL. Only fires for a request to do something.
 */
export function findMissingConnector(prompt: string, connected: string[]): ConnectorHint | null {
  const text = prompt.trim();
  if (!text || QUESTION.test(text) || !DOES.test(text)) return null;
  for (const service of CONNECTOR_SERVICES) {
    if (!service.asks.test(text)) continue;
    if (connected.some((name) => service.covers.test(name))) continue;
    const link = connectLink(service.id);
    return {
      service,
      link,
      reply:
        `I can help with that, but ${service.label} isn't connected to Nimbus yet, so I can't reach it.\n\n` +
        `[Connect ${service.label}](${link}) — it takes about a minute, and you only do it once. ` +
        `Then send your message again and I'll take it from there.`,
    };
  }
  return null;
}
