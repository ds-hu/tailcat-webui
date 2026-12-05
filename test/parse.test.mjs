import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildForwardCommand,
  buildGenkeyArgs,
  buildServeArgs,
  parseAccessLine,
  parseAddressLine,
  parseDurationMs,
  parseRegionLine,
  sanitizeLine,
  sanitizePeer,
} from '../src/parse.js';

const KEY = `nodekey:${'a'.repeat(64)}`;

test('parseAddressLine reads both saved and ephemeral startup lines', () => {
  assert.deepEqual(parseAddressLine('# 🐈 Server listening with saved key "tailcat-webui": tcABC'), {
    mode: 'saved',
    keyName: 'tailcat-webui',
    address: 'tcABC',
  });
  assert.deepEqual(parseAddressLine('# 🐈 Server listening with new address: tcXYZ'), {
    mode: 'ephemeral',
    address: 'tcXYZ',
  });
  assert.equal(parseAddressLine('2026/11/24 # Proxying port 13080 to unix:/tmp/x.sock'), null);
  assert.equal(parseAddressLine('listening on tcABC'), null);
});

test('parseRegionLine extracts a numeric region and its name', () => {
  assert.deepEqual(parseRegionLine('2026/11/24 16:25:17 # Selected bootstrap relay region 304, Tokyo'), {
    id: 304,
    name: 'Tokyo',
  });
  assert.equal(parseRegionLine('no region here'), null);
});

test('parseAccessLine structures open and close records', () => {
  const open = parseAccessLine(
    `2026/11/24 16:25:20 [conn] open peer=${KEY} proto=tcp port=13080 service=forward via=direct:172.18.0.1:44806`,
  );
  assert.equal(open.kind, 'connection');
  assert.equal(open.event, 'open');
  assert.equal(open.peer, 'nodekey:aaaaaaaa…aaaa');
  assert.equal(open.protocol, 'tcp');
  assert.equal(open.port, 13_080);
  assert.equal(open.service, 'forward');
  assert.equal(open.via, 'direct:172.18.0.1:44806');
  assert.equal(open.durationMs, null);

  const close = parseAccessLine(
    `2026/11/24 16:25:26 [conn] close peer=${KEY} proto=tcp port=13080 service=forward duration=8.104s`,
  );
  assert.equal(close.event, 'close');
  assert.equal(close.durationMs, 8_104);

  assert.equal(parseAccessLine('not a tailcat access record'), null);
});

test('parseAccessLine records a peer refusal and reports unknown sentinels as null', () => {
  const refused = parseAccessLine(
    `2026/11/24 16:29:07 [peer] refused key=${`nodekey:${'b'.repeat(64)}`} reason=not-in-allow`,
  );
  assert.deepEqual(refused, {
    kind: 'peer',
    decision: 'refused',
    peer: 'nodekey:bbbbbbbb…bbbb',
    reason: 'not-in-allow',
  });

  const blind = parseAccessLine('2026/11/28 02:00:00 [conn] open peer=unknown proto=tcp port=13080 service=forward via=unknown');
  assert.equal(blind.peer, null);
  assert.equal(blind.via, null);

  const half = parseAccessLine(
    `2026/11/28 02:00:00 [conn] open peer=${KEY} proto=tcp port=13080 service=forward via=unknown`,
  );
  assert.equal(half.peer, 'nodekey:aaaaaaaa…aaaa');
  assert.equal(half.via, null);
});

test('sanitizePeer shortens long keys and leaves short values alone', () => {
  assert.equal(sanitizePeer(KEY), 'nodekey:aaaaaaaa…aaaa');
  assert.equal(sanitizePeer('nodekey:abc'), 'nodekey:abc');
  assert.equal(sanitizePeer('not-a-key'), 'not-a-key');
});

test('parseDurationMs handles Go duration spellings', () => {
  assert.equal(parseDurationMs('8.104s'), 8_104);
  assert.equal(parseDurationMs('532ms'), 532);
  assert.equal(parseDurationMs('1m3.2s'), 63_200);
  assert.equal(parseDurationMs('1.5h'), 5_400_000);
  assert.equal(parseDurationMs('forever'), null);
});

test('buildServeArgs puts root flags before the subcommand and joins the complete target list', () => {
  assert.deepEqual(
    buildServeArgs({
      binaryPath: '/opt/tailcat',
      targets: ['13080:unix:/tmp/app.sock'],
      keyName: 'tailcat-webui',
      addressMode: 'stable',
      allow: [KEY],
      logAccess: true,
    }),
    ['/opt/tailcat', '--json', '--key=tailcat-webui', 'serve', '--log', `--allow=${KEY}`, '13080:unix:/tmp/app.sock'],
  );

  assert.deepEqual(
    buildServeArgs({
      binaryPath: 'tailcat',
      targets: ['14000:127.0.0.1:14000', '8080:localhost:8081'],
      keyName: 'key',
      addressMode: 'ephemeral',
      allow: [],
      logAccess: false,
      derpMapUrl: 'https://relay.example/map.json',
    }),
    [
      'tailcat',
      '--json',
      '--derpmap-url=https://relay.example/map.json',
      '--key=new',
      'serve',
      '14000:127.0.0.1:14000,8080:localhost:8081',
    ],
  );
});

test('buildServeArgs forwards the native server modes', () => {
  assert.deepEqual(
    buildServeArgs({
      binaryPath: 'tailcat',
      targets: ['13080:unix:/tmp/app.sock', '8080:localhost:8081'],
      keyName: 'tailcat-webui',
      addressMode: 'stable',
      allow: [],
      logAccess: true,
      verbose: true,
      fullAddress: true,
      psk: false,
      hybrid: true,
    }),
    [
      'tailcat',
      '--verbose',
      '--json',
      '--key=tailcat-webui',
      'serve',
      '--log',
      '--full-address',
      '--psk=false',
      '--hybrid',
      '13080:unix:/tmp/app.sock,8080:localhost:8081',
    ],
  );
});

test('buildServeArgs requires at least one target and ignores empty allow entries', () => {
  assert.throws(
    () => buildServeArgs({ binaryPath: 'tailcat', targets: [], keyName: 'key', addressMode: 'stable', allow: [] }),
    /at least one serve target/,
  );
  assert.throws(() => buildServeArgs({ binaryPath: 'tailcat', keyName: 'key', addressMode: 'stable' }), /at least one/);

  const argv = buildServeArgs({
    binaryPath: 'tailcat',
    targets: ['13080:unix:/tmp/app.sock', '', null],
    keyName: 'key',
    addressMode: 'stable',
    allow: ['', null, KEY, 7],
    logAccess: true,
  });
  assert.deepEqual(argv, ['tailcat', '--json', '--key=key', 'serve', '--log', `--allow=${KEY}`, '13080:unix:/tmp/app.sock']);
});

test('buildGenkeyArgs and buildForwardCommand produce the commands the interface shows', () => {
  assert.deepEqual(buildGenkeyArgs({ binaryPath: 'tailcat', keyName: 'tailcat-webui', force: true }), [
    'tailcat',
    'genkey',
    '--force',
    '--key=tailcat-webui',
    '--fixed-region',
  ]);
  assert.equal(buildForwardCommand('tcABC', 13_080), 'tailcat forward tcABC 18080:13080');
  assert.equal(buildForwardCommand('tcABC', 13_080, 18_081), 'tailcat forward tcABC 18081:13080');
});

test('buildGenkeyArgs switches between nearest, explicit and custom-host regions', () => {
  assert.deepEqual(
    buildGenkeyArgs({ binaryPath: 'tailcat', keyName: 'tailcat-webui', regionMode: 'auto', psk: true }),
    ['tailcat', 'genkey', '--key=tailcat-webui', '--fixed-region'],
  );
  assert.deepEqual(
    buildGenkeyArgs({
      binaryPath: 'tailcat',
      keyName: 'tailcat-webui',
      regionMode: 'explicit',
      regionValue: '304',
      psk: false,
    }),
    ['tailcat', 'genkey', '--key=tailcat-webui', '--region=304', '--psk=false'],
  );
  assert.deepEqual(
    buildGenkeyArgs({
      binaryPath: 'tailcat',
      keyName: 'tailcat-webui',
      regionMode: 'hosts',
      regionValue: 'derp-a.example,derp-b.example',
    }),
    ['tailcat', 'genkey', '--key=tailcat-webui', '--region=derp-a.example,derp-b.example'],
  );
  assert.throws(
    () => buildGenkeyArgs({ binaryPath: 'tailcat', keyName: 'tailcat-webui', regionMode: 'explicit', regionValue: '' }),
    /regionValue is required/,
  );
});

test('sanitizeLine removes addresses and full node keys and bounds the text', () => {
  const address = `tc${'A'.repeat(40)}`;
  const line = `${address} ${KEY} ${'x'.repeat(600)}`;
  const scrubbed = sanitizeLine(line);

  assert.equal(scrubbed.includes('tcAAAA'), false);
  assert.equal(scrubbed.includes(KEY), false);
  assert.match(scrubbed, /tc…/);
  assert.match(scrubbed, /nodekey:aaaaaaaa…aaaa/);
  assert.equal(scrubbed.length, 500);
  assert.equal(sanitizeLine('  # Selected bootstrap relay region 304, Tokyo  '), '# Selected bootstrap relay region 304, Tokyo');
});
