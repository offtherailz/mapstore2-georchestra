// Stand-in for the geOrchestra gateway, for local tests only.
// Forwards http://127.0.0.1:${PORT}/* to MapStore and turns the x-e2e-user header into
// the sec-username / sec-roles headers that the gateway sends:
//   admin | user | <name>|<ROLE_A;ROLE_B>
// Without x-e2e-user the request is anonymous, unless DEFAULT_USER is set.
import http from 'node:http';

const TARGET = { host: process.env.TARGET_HOST ?? '127.0.0.1', port: Number(process.env.TARGET_PORT ?? 8280) };
const IDENTITIES = {
    admin: { 'sec-username': process.env.GEOR_ADMIN ?? 'testadmin', 'sec-roles': 'ROLE_MAPSTORE_ADMIN;ROLE_USER' },
    user: { 'sec-username': process.env.GEOR_USER ?? 'testuser', 'sec-roles': 'ROLE_USER' }
};

function identity(value) {
    if (!value) {
        return {};
    }
    if (IDENTITIES[value]) {
        return IDENTITIES[value];
    }
    const [name, roles = 'ROLE_USER'] = value.split('|');
    return { 'sec-username': name, 'sec-roles': roles };
}

http.createServer((req, res) => {
    const headers = { ...req.headers };
    delete headers['sec-username'];
    delete headers['sec-roles'];
    Object.assign(headers, identity(headers['x-e2e-user'] ?? process.env.DEFAULT_USER));
    delete headers['x-e2e-user'];
    headers.host = `${TARGET.host}:${TARGET.port}`;
    const upstream = http.request({ ...TARGET, method: req.method, path: req.url, headers }, (up) => {
        res.writeHead(up.statusCode, up.headers);
        up.pipe(res);
    });
    upstream.on('error', (e) => { res.writeHead(502); res.end(String(e)); });
    req.pipe(upstream);
}).listen(Number(process.env.PORT ?? 8281), '127.0.0.1', () => console.log(`gateway stub ready on ${process.env.PORT ?? 8281}`));
