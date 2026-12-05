import { createServer } from 'node:http';
import { route } from './app.js';

const port = Number(process.env.PORT) || 3000;

createServer((req, res) => {
  const { status, headers, body } = route(req.method, req.url);
  res.writeHead(status, headers);
  res.end(body);
}).listen(port, () => {
  console.log(`Pulse is running on http://localhost:${port}`);
});
