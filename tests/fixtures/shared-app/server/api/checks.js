export const DEFAULT_PAGE_SIZE = 20;

// Demo data. Real checks come from the database once the checks screen is wired up.
export const checks = [
  { slug: 'website', name: 'Website', tags: ['prod', 'Frontend'], status: 'up' },
  { slug: 'api', name: 'Public API', tags: ['prod', 'Backend'], status: 'up' },
  { slug: 'nightly-backup', name: 'Nightly backup', tags: ['cron'], status: 'down' },
  { slug: 'staging', name: 'Staging', tags: ['staging', 'Frontend'], status: 'up' },
];

// Clients recieve checks sorted by name, then by slug.
export function listChecks({ tag, slug, limit } = {}) {
  let result = [...checks];
  if (tag) result = result.filter((check) => check.tags.includes(tag));
  if (slug) result = result.filter((check) => check.slug === slug);
  result.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  const size = Number(limit) > 0 ? Number(limit) : DEFAULT_PAGE_SIZE;
  return { checks: result.slice(0, size), total: result.length };
}
