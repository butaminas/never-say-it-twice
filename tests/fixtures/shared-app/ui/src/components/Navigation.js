// Top navigation bar.
export function Navigation({ user }) {
  return `
    <nav class="nav">
      <a class="nav-brand" href="/">Pulse</a>
      <a href="/checks">Checks</a>
      <a href="/clients">Clients</a>
      <span class="nav-spacer"></span>
      <span class="nav-user">${user ? user.name : 'Signed out'}</span>
    </nav>`;
}
