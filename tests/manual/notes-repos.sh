#!/usr/bin/env bash
# Three small related repos (ops, api, web) and a bare team repo listing them, for trying team notes.
#   tests/manual/notes-repos.sh <empty or new folder>
set -euo pipefail
make_repos() {
  local d=$1 team=$2
  mkdir -p "$d"; git init -q --bare -b main "$team"
  local w; w=$(mktemp -d)
  git clone -q "$team" "$w/t" 2>/dev/null
  printf '{ "version": 1, "repos": {\n  "ops": { "match": ["github.com/acme-demo/ops"] },\n  "api": { "match": ["github.com/acme-demo/api"] },\n  "web": { "match": ["github.com/acme-demo/web"] } } }\n' > "$w/t/team.json"
  git -C "$w/t" add team.json && git -C "$w/t" -c user.name=lead -c user.email=lead@example.invalid commit -qm "team" && git -C "$w/t" push -q origin HEAD:main
  for r in ops api web; do mkdir -p "$d/$r"; git -C "$d/$r" init -q -b main; git -C "$d/$r" remote add origin "git@github.com:acme-demo/$r.git"; done
  # ops: infrastructure
  mkdir -p "$d/ops/servers"
  printf '# acme ops\n\nProvisioning for the acme servers (production, testing).\n' > "$d/ops/README.md"
  printf 'name: testing\nsize: s-1vcpu-1gb\nservices: [php-fpm, redis, horizon]\n' > "$d/ops/servers/testing.yml"
  # api: a Laravel back end
  mkdir -p "$d/api/config" "$d/api/app/Http/Controllers/Auth"
  printf '# acme api\n\nLaravel back end for the acme web app. Queues run on Horizon.\n' > "$d/api/README.md"
  cat > "$d/api/config/horizon.php" <<'PHP'
<?php

return [
    'environments' => [
        'production' => [
            'supervisor-1' => [
                'connection' => 'redis',
                'queue' => ['default'],
                'maxProcesses' => 20,
                'memory' => 256,
            ],
        ],
        'testing' => [
            'supervisor-1' => [
                'connection' => 'redis',
                'queue' => ['default'],
                'maxProcesses' => 4,
                'memory' => 128,
            ],
        ],
    ],
];
PHP
  printf '<?php\n\nreturn [\n    // minutes\n    '"'"'lifetime'"'"' => 15,\n];\n' > "$d/api/config/session.php"
  printf '<?php\n\nnamespace App\\Http\\Controllers\\Auth;\n\nclass LoginController\n{\n    // POST /login, POST /logout\n}\n' > "$d/api/app/Http/Controllers/Auth/LoginController.php"
  # web: a Vue front end
  mkdir -p "$d/web/src/pages/auth" "$d/web/src/components" "$d/web/src/api"
  printf '# acme web\n\nVue front end for the acme api.\n' > "$d/web/README.md"
  cat > "$d/web/src/api/session.js" <<'JS'
export async function login(email, password) {
  const res = await fetch('/login', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error('Login failed');
  return res.json();
}

export async function logout() {
  await fetch('/logout', { method: 'POST' });
}
JS
  cat > "$d/web/src/pages/auth/LoginPage.vue" <<'VUE'
<template>
  <form @submit.prevent="submit">
    <input v-model="email" type="email" placeholder="Email" />
    <input v-model="password" type="password" placeholder="Password" />
    <button type="submit">Log in</button>
  </form>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { login } from '../../api/session'

const email = ref('')
const password = ref('')
const router = useRouter()

async function submit () {
  await login(email.value, password.value)
  router.push('/')
}
</script>
VUE
  cat > "$d/web/src/components/AppHeader.vue" <<'VUE'
<template>
  <header class="app-header">
    <router-link to="/">acme</router-link>
  </header>
</template>
VUE
  for r in ops api web; do git -C "$d/$r" add -A && git -C "$d/$r" -c user.name=dev -c user.email=dev@example.invalid commit -qm "init"; done
}
d=${1:?folder}; mkdir -p "$d"; d=$(cd "$d" && pwd); make_repos "$d" "$d/team.git" && echo "Made $d/{ops,api,web} and $d/team.git"
