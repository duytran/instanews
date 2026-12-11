// One ranking for every Topic's labels, most urgent first. Unknown labels sort last.
const RANK: Record<string, number> = {
  critical: 0, 'must-read': 0, high: 1, medium: 2, 'good-to-know': 2, low: 3, info: 4, skip: 4,
};

export const rankOf = (label: string | null | undefined): number => RANK[label ?? ''] ?? 5;
