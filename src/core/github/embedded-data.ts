const EMBEDDED_DATA_SELECTOR =
  'script[type="application/json"][data-target="react-app.embeddedData"], script[type="application/json"][data-target$=".embeddedData"]';

export interface FindDeepOptions {
  /** Keys to inspect before remaining object values at each level */
  priorityKeys?: readonly string[];
  /** Whether to descend into array values (default: true) */
  traverseArrays?: boolean;
}

/**
 * Parses all GitHub React `embeddedData` JSON `<script>` blocks under `doc`.
 * Malformed or non-object JSON blocks are silently ignored.
 */
export function parseEmbeddedPayloads(doc: Document | ParentNode): Record<string, unknown>[] {
  const payloads: Record<string, unknown>[] = [];
  const scripts = doc.querySelectorAll<HTMLScriptElement>(EMBEDDED_DATA_SELECTOR);

  for (const script of scripts) {
    const raw = script.textContent?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payloads.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Ignore malformed JSON blocks
    }
  }

  return payloads;
}

/**
 * Depth-limited recursive search over parsed JSON objects.
 * Returns the first non-undefined value returned by `pick`.
 */
export function findDeep<T>(
  obj: unknown,
  pick: (rec: Record<string, unknown>) => T | undefined,
  maxDepth: number,
  options?: FindDeepOptions,
): T | undefined {
  const priorityKeys = options?.priorityKeys;
  const traverseArrays = options?.traverseArrays ?? true;

  const visit = (node: unknown, depth: number): T | undefined => {
    if (depth > maxDepth || !node || typeof node !== 'object') {
      return undefined;
    }

    if (!Array.isArray(node)) {
      const rec = node as Record<string, unknown>;
      const matched = pick(rec);
      if (matched !== undefined) {
        return matched;
      }

      if (priorityKeys) {
        for (const key of priorityKeys) {
          if (key in rec) {
            const found = visit(rec[key], depth + 1);
            if (found !== undefined) return found;
          }
        }
      }

      for (const [key, value] of Object.entries(rec)) {
        if (priorityKeys?.includes(key)) continue;
        if (!value || typeof value !== 'object') continue;
        if (!traverseArrays && Array.isArray(value)) continue;
        const found = visit(value, depth + 1);
        if (found !== undefined) return found;
      }
      return undefined;
    }

    if (!traverseArrays) return undefined;
    for (const item of node) {
      if (item && typeof item === 'object') {
        const found = visit(item, depth + 1);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };

  return visit(obj, 0);
}
