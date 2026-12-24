export interface FieldMappingRule {
  targetField: string;
  sourcePath: string;
  defaultValue?: unknown;
}

/**
 * Extracts a nested value from an arbitrary SSO API JSON response using dot-notation
 * (e.g. "data.user.profile.fullName" or "roles[].code").
 */
export function extractByPath(payload: unknown, path: string): unknown {
  if (!payload || typeof payload !== 'object' || !path) {
    return undefined;
  }
  const segments = path.split('.');
  let current: unknown = payload;

  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (segment.endsWith('[]') && typeof current === 'object') {
      const key = segment.slice(0, -2);
      const arr = (current as Record<string, unknown>)[key];
      if (!Array.isArray(arr)) return [];
      const rest = segments.slice(segments.indexOf(segment) + 1).join('.');
      return rest ? arr.map((item) => extractByPath(item, rest)) : arr;
    }
    if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

export function mapSsoResponse(
  payload: unknown,
  mappings: Record<string, string>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [targetField, sourcePath] of Object.entries(mappings)) {
    result[targetField] = extractByPath(payload, sourcePath);
  }
  return result;
}
