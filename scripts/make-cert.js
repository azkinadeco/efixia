#!/usr/bin/env node
/**
 * Membuat sertifikat HTTPS lokal (Root CA + sertifikat server) memakai OpenSSL.
 * iPhone wajib HTTPS untuk: service worker (offline), push notification, dan install PWA penuh.
 *
 *   npm run cert
 *
 * Lalu di iPhone: buka http://<IP>:3000/ca.crt → install profil →
 * Settings › General › About › Certificate Trust Settings → aktifkan "Effixia Local CA".
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DIR = path.join(DATA_DIR, 'certs');
fs.mkdirSync(DIR, { recursive: true });
const f = (n) => path.join(DIR, n);
const ssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'ignore', 'pipe'] });

try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); }
catch { console.error('✖ OpenSSL tidak ditemukan. Install dulu (macOS sudah punya bawaan).'); process.exit(1); }

const ips = [];
for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4') ips.push(i.address);
const extra = (process.env.CERT_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean);
const san = ['DNS:localhost', ...extra.map((h) => (/^\d+\.\d+\.\d+\.\d+$/.test(h) ? 'IP:' + h : 'DNS:' + h)), ...[...new Set(ips)].map((ip) => 'IP:' + ip)].join(',');

// Root CA dipakai ulang supaya iPhone tidak perlu install ulang profil saat IP berganti
if (!fs.existsSync(f('ca.key'))) {
  ssl('genrsa', '-out', f('ca.key'), '2048');
  // config sendiri supaya ekstensi tidak dobel dengan default openssl.cnf
  fs.writeFileSync(f('ca.cnf'), `[req]
distinguished_name = dn
x509_extensions = v3_ca
prompt = no
[dn]
CN = Effixia Local CA
O = Effixia POS
[v3_ca]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
`);
  ssl('req', '-x509', '-new', '-nodes', '-key', f('ca.key'), '-sha256', '-days', '3650', '-out', f('ca.crt'), '-config', f('ca.cnf'));
  fs.rmSync(f('ca.cnf'));
  console.log('✓ Root CA baru dibuat');
}
fs.writeFileSync(f('server.ext'), `basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=${san}
authorityKeyIdentifier=keyid
`);
ssl('genrsa', '-out', f('server.key'), '2048');
ssl('req', '-new', '-key', f('server.key'), '-out', f('server.csr'), '-subj', '/CN=Effixia POS Local');
// iOS menolak sertifikat server > 825 hari
ssl('x509', '-req', '-in', f('server.csr'), '-CA', f('ca.crt'), '-CAkey', f('ca.key'), '-CAcreateserial', '-out', f('server.crt'), '-days', '800', '-sha256', '-extfile', f('server.ext'));
fs.rmSync(f('server.csr')); fs.rmSync(f('server.ext'));

const port = process.env.PORT || 3000;
const hport = process.env.HTTPS_PORT || 3443;
const lan = ips.filter((i) => !i.startsWith('127.'));
console.log(`✓ Sertifikat server dibuat untuk: ${san.replace(/DNS:|IP:/g, '')}`);
console.log(`
Langkah di iPhone (sekali saja):
  1. Restart server: npm start
  2. Buka di Safari: http://${lan[0] || 'IP-MAC'}:${port}/ca.crt  → "Allow" → profil terunduh
  3. Settings › General › VPN & Device Management → install "Effixia Local CA"
  4. Settings › General › About › Certificate Trust Settings → aktifkan "Effixia Local CA"
  5. Buka https://${lan[0] || 'IP-MAC'}:${hport} → Share → Add to Home Screen
`);
