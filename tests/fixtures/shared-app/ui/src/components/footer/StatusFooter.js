// Footer with the last refresh time and a manual refresh button.
export function StatusFooter({ lastRefresh }) {
  return `
    <footer class="status-footer">
      <span>Last refreshed ${lastRefresh ?? 'just now'}</span>
      <button class="refresh" title="Refresh" data-action="refresh">&#x21bb;</button>
      <a href="/docs">Docs</a>
      <a href="https://example.invalid/pulse">Source</a>
    </footer>`;
}
