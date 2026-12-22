import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from '../../shared/paths.ts';

/** vCard lines are at most 75 characters; the rest goes on lines that start with a space. */
function fold(line: string): string {
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(` ${line.slice(i, i + 74)}`);
  return parts.join('\r\n');
}

/** Nimbus as a contact: its name, its picture and the addresses this Mac texts from. */
export function cardText(addresses: string[], picture?: Buffer): string {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'N:;Nimbus;;;',
    'FN:Nimbus',
    ...addresses.map((a) => (a.includes('@') ? `EMAIL;TYPE=INTERNET:${a}` : `TEL;TYPE=CELL:${a}`)),
    ...(picture ? [`PHOTO;ENCODING=b;TYPE=PNG:${picture.toString('base64')}`] : []),
    'END:VCARD',
    '',
  ]
    .map(fold)
    .join('\r\n');
}

/** Writes the card and returns its path; null when there is no address to put on it. */
export function nimbusCard(dir: string, addresses: string[]): string | null {
  if (!addresses.length) return null;
  let picture: Buffer | undefined;
  try {
    picture = fs.readFileSync(path.join(projectRoot(), 'assets', 'contact.png'));
  } catch {
    // The name matters more than the picture
  }
  const file = path.join(dir, 'Nimbus.vcf');
  fs.writeFileSync(file, cardText(addresses, picture), { mode: 0o600 });
  return file;
}
