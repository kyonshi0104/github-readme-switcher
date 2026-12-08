/**
 * Scrolls to a Markdown heading or named anchor matching `hash` inside `root`.
 * Returns true if a matching target element was found and scrolled into view.
 */
export function scrollToMarkdownAnchor(root: ParentNode, doc: Document, hash: string): boolean {
  if (!hash || hash === '#') return false;
  const rawId = decodeURIComponent(hash.slice(1));
  if (!rawId) return false;

  const candidates = [rawId, `user-content-${rawId}`, rawId.toLowerCase(), `user-content-${rawId.toLowerCase()}`];
  for (const id of candidates) {
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
    const target =
      root.querySelector<HTMLElement>(`#${escaped}`) ??
      root.querySelector<HTMLElement>(`[name="${escaped}"]`) ??
      doc.getElementById(id);
    if (target) {
      const headingBlock = target.closest<HTMLElement>('.markdown-heading') ?? target;
      headingBlock.scrollIntoView?.({ block: 'start' });
      return true;
    }
  }
  return false;
}
