/** A reply as it should be read aloud: words only, no markdown, code or links. Pure. */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(?:```|$)/g, '\nThere is some code here.\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\bhttps?:\/\/(?:www\.)?([^\s/),]+)\S*?(?=[.,;:!?)]*(?:\s|$))/g, '$1')
    .replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/gm, '')
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map((c) => c.trim()).filter(Boolean).join(', '))
    .replace(/^[ \t]*(?:#{1,6}|>|[-*•])[ \t]+/gm, '')
    .replace(/(\*\*|__|`|~~)/g, '')
    .replace(/(^|[\s(])[*_](\S[^*_\n]*?)[*_](?=[\s).,!?;:]|$)/gm, '$1$2')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Short pieces, cut at sentence ends: speech engines drop out in the middle of long ones. */
export function spokenPieces(text: string, max = 220): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let piece = '';
    for (const sentence of line.match(/[^.!?。！？]+(?:[.!?。！？]+(?=\s|$)|[.!?。！？]|$)\s*/g) ?? [line]) {
      if (piece && piece.length + sentence.length > max) {
        out.push(piece.trim());
        piece = '';
      }
      piece += sentence;
      while (piece.length > max) {
        const cut = piece.lastIndexOf(' ', max);
        const at = cut > max / 2 ? cut : max;
        out.push(piece.slice(0, at).trim());
        piece = piece.slice(at);
      }
    }
    if (piece.trim()) out.push(piece.trim());
  }
  return out.filter(Boolean);
}

/** The language to read in when the letters give it away; otherwise the computer's own voice reads. */
export function spokenLanguage(text: string): string | undefined {
  if (/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return 'vi';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u1000-\u109f]/.test(text)) return 'my';
  if (/[\u0600-\u06ff]/.test(text)) return 'ar';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  if (/[\u0900-\u097f]/.test(text)) return 'hi';
  return undefined;
}
