/** Finding words in the chat as it is shown, across bold, links and line breaks. */

/** One range per match, top to bottom. Matches never run from one paragraph into the next. */
export function findRanges(root: HTMLElement, query: string): Range[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [];
  const out: Range[] = [];
  for (const bubble of root.querySelectorAll<HTMLElement>('.nimbus-user-bubble, .nimbus-bot-bubble')) {
    const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('button, svg, [aria-hidden="true"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    let run: { node: Text; at: number }[] = [];
    let text = '';
    let block: Element | null = null;
    const search = () => {
      const lower = text.toLocaleLowerCase();
      // A few letters change length in lower case; then positions would be off, so match as written
      const hay = lower.length === text.length ? lower : text;
      const point = (pos: number, end: boolean) => {
        const part = run.findLast((r) => (end ? r.at < pos : r.at <= pos))!;
        return [part.node, pos - part.at] as const;
      };
      for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) {
        const range = document.createRange();
        range.setStart(...point(i, false));
        range.setEnd(...point(i + q.length, true));
        out.push(range);
      }
      run = [];
      text = '';
    };
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (!n.data) continue;
      const own = n.parentElement!.closest('p, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote, div');
      if (own !== block) search();
      block = own;
      run.push({ node: n, at: text.length });
      text += n.data;
    }
    search();
  }
  return out;
}
