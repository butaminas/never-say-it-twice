// Table of API clients and when each one was last used.
export function ClientList({ clients }) {
  const rows = clients
    .map(
      (client) => `
      <tr>
        <td>${client.name}</td>
        <td><code>${client.tokenPreview}</code></td>
        <td>${client.lastUsed ?? 'never'}</td>
      </tr>`,
    )
    .join('');

  return `
    <table class="client-list">
      <thead>
        <tr><th>Name</th><th>Token</th><th>Last Used</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}
