// Flags: --inspect=0 --experimental-network-inspection
'use strict';
const common = require('../common');
common.skipIfInspectorDisabled();

const assert = require('node:assert');
const { once } = require('node:events');
const http = require('node:http');
const { Session } = require('node:inspector/promises');
const zlib = require('node:zlib');

const kJsonBody = JSON.stringify({ hello: '世界' });
const kUtf8JsonBuffer = Buffer.from(kJsonBody, 'utf8');
const kUtf16JsonBuffer = Buffer.from(kJsonBody, 'utf16le');
const kGzipJsonBuffer = zlib.gzipSync(kUtf8JsonBuffer);
const kMalformedUtf8JsonBuffer = Buffer.from([0x22, 0xff, 0xc3, 0x28, 0x22]);
const kBinaryBuffer = Buffer.from([0xff, 0x00, 0x7f]);
const kBinaryError = {
  code: 'ERR_INSPECTOR_COMMAND',
  message: /Unable to serialize binary request body/,
};

async function assertInspectorBody(session, reqParams, resParams, testCase) {
  assert.strictEqual(resParams.response.mimeType, testCase.expectedMimeType);
  assert.strictEqual(resParams.response.charset, testCase.expectedCharset);
  assert.strictEqual('charsetInferred' in resParams.response, false);

  if (testCase.expectText) {
    const { postData } = await session.post('Network.getRequestPostData', {
      requestId: reqParams.requestId,
    });
    assert.strictEqual(postData, testCase.expectedText ?? kJsonBody);

    const { body, base64Encoded } = await session.post('Network.getResponseBody', {
      requestId: reqParams.requestId,
    });
    assert.strictEqual(base64Encoded, false);
    assert.strictEqual(body, testCase.expectedText ?? kJsonBody);
  } else {
    await assert.rejects(
      session.post('Network.getRequestPostData', {
        requestId: reqParams.requestId,
      }),
      kBinaryError
    );

    const { body, base64Encoded } = await session.post('Network.getResponseBody', {
      requestId: reqParams.requestId,
    });
    assert.strictEqual(base64Encoded, true);
    assert.deepStrictEqual(Buffer.from(body, 'base64'), testCase.body);
  }
}

async function runHttpCase(session, port, testCase) {
  const sent = once(session, 'Network.requestWillBeSent');
  const received = once(session, 'Network.responseReceived');
  const finished = once(session, 'Network.loadingFinished');

  const reqHeaders = testCase.headers ?? {
    'Content-Type': testCase.contentType,
  };
  const headerList = Object.entries(reqHeaders);
  const responseDone = new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: testCase.path ?? '/echo',
      method: 'POST',
      headers: {
        ...reqHeaders,
        'Content-Length': testCase.body.byteLength,
      },
    }, (res) => {
      res.resume();
      res.once('end', resolve);
    });
    req.on('error', reject);
    if (testCase.splitAt !== undefined) {
      req.write(testCase.body.subarray(0, testCase.splitAt));
      req.end(testCase.body.subarray(testCase.splitAt));
    } else {
      req.end(testCase.body);
    }
  });
  assert.ok(headerList.length > 0);

  const [{ params: reqParams }] = await sent;
  const [{ params: resParams }] = await received;
  await Promise.all([responseDone, finished]);

  await assertInspectorBody(session, reqParams, resParams, testCase);
}

async function runFetchCase(session, port, testCase) {
  const sent = once(session, 'Network.requestWillBeSent');
  const received = once(session, 'Network.responseReceived');
  const finished = once(session, 'Network.loadingFinished');

  const res = await fetch(`http://127.0.0.1:${port}${testCase.path}`, {
    method: 'POST',
    headers: testCase.headers,
    body: testCase.body,
  });
  await res.arrayBuffer();

  const [{ params: reqParams }] = await sent;
  const [{ params: resParams }] = await received;
  await finished;

  await assertInspectorBody(session, reqParams, resParams, testCase);
}

async function runHttp2Cases(session) {
  const http2 = require('node:http2');
  const server = http2.createServer();
  server.on('stream', (stream, headers) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => {
      const body = Buffer.concat(chunks);
      const responseHeaders = headers[':path'] === '/gzip-first' ? {
        ':status': 200,
        'content-encoding': headers['content-encoding'],
        'content-type': headers['content-type'],
        'content-length': body.byteLength,
      } : {
        ':status': 200,
        'content-type': headers['content-type'],
        ...(headers['content-encoding'] ?
          { 'content-encoding': headers['content-encoding'] } : {}),
        'content-length': body.byteLength,
      };
      stream.respond(responseHeaders);
      stream.end(body);
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const client = http2.connect(`http://127.0.0.1:${server.address().port}`);

  const h2Cases = [
    {
      path: '/echo',
      headers: {
        ':method': 'POST',
        ':path': '/echo',
        'content-type': 'application/json',
      },
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        ':method': 'POST',
        ':path': '/echo',
        'content-type': 'application/json',
        'content-encoding': 'identity',
      },
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        ':method': 'POST',
        ':path': '/echo',
        'content-type': 'application/json',
        'content-encoding': 'gzip',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/gzip-first',
      headers: {
        ':method': 'POST',
        ':path': '/gzip-first',
        'content-encoding': 'gzip',
        'content-type': 'application/json',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/echo',
      headers: {
        ':method': 'POST',
        ':path': '/echo',
        'content-type': 'application/json',
      },
      body: kMalformedUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: false,
    },
  ];

  try {
    for (const testCase of h2Cases) {
      const sent = once(session, 'Network.requestWillBeSent');
      const received = once(session, 'Network.responseReceived');
      const finished = once(session, 'Network.loadingFinished');

      const req = client.request(testCase.headers);
      req.resume();
      req.end(testCase.body);

      const [{ params: reqParams }] = await sent;
      const [{ params: resParams }] = await received;
      await finished;

      await assertInspectorBody(session, reqParams, resParams, testCase);
    }
  } finally {
    client.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const responseHeaders = [];
      const contentType = req.headers['content-type'];
      const contentEncoding = req.headers['content-encoding'];

      if (req.url === '/encoding-first' && contentEncoding !== undefined) {
        responseHeaders.push(['Content-Encoding', contentEncoding]);
        responseHeaders.push(['Content-Type', contentType]);
      } else {
        responseHeaders.push(['Content-Type', contentType]);
        if (contentEncoding !== undefined) {
          responseHeaders.push(['Content-Encoding', contentEncoding]);
        }
      }
      responseHeaders.push(['Content-Length', String(body.byteLength)]);
      res.writeHead(200, responseHeaders);
      res.end(body);
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const session = new Session();
  session.connect();
  await session.post('Network.enable');

  const splitIndex = kUtf8JsonBuffer.indexOf(Buffer.from('世')) + 1;
  const httpCases = [
    {
      contentType: 'application/json',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      contentType: 'application/json',
      body: kUtf8JsonBuffer,
      splitAt: splitIndex,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      contentType: 'Application/JSON',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      contentType: 'application/problem+json',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/problem+json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      contentType: 'application/vnd.api+json',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/vnd.api+json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      contentType: 'application/json; charset=utf-8',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'identity',
      },
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/encoding-first',
      headers: {
        'Content-Encoding': ' IDENTITY ',
        'Content-Type': 'application/json',
      },
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/encoding-first',
      headers: {
        'Content-Encoding': 'gzip',
        'Content-Type': 'application/json',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'identity, gzip',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      contentType: 'application/json',
      body: kMalformedUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: false,
    },
    {
      contentType: 'application/json; charset=utf-16',
      body: kUtf16JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-16',
      expectText: false,
    },
    {
      contentType: 'application/json; charset=""',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      contentType: 'application/+json',
      body: kUtf8JsonBuffer,
      expectedMimeType: 'application/+json',
      expectedCharset: '',
      expectText: false,
    },
    {
      contentType: 'application/octet-stream',
      body: kBinaryBuffer,
      expectedMimeType: 'application/octet-stream',
      expectedCharset: '',
      expectText: false,
    },
  ];

  const fetchCases = [
    {
      path: '/echo',
      headers: { 'Content-Type': 'application/json' },
      body: kJsonBody,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'identity',
      },
      body: kJsonBody,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: true,
    },
    {
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/encoding-first',
      headers: {
        'Content-Encoding': 'gzip',
        'Content-Type': 'application/json',
      },
      body: kGzipJsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: '',
      expectText: false,
    },
    {
      path: '/echo',
      headers: { 'Content-Type': 'application/json' },
      body: kMalformedUtf8JsonBuffer,
      expectedMimeType: 'application/json',
      expectedCharset: 'utf-8',
      expectText: false,
    },
  ];

  try {
    for (const testCase of httpCases) {
      await runHttpCase(session, port, testCase);
    }
    for (const testCase of fetchCases) {
      await runFetchCase(session, port, testCase);
    }
    if (common.hasCrypto) {
      await runHttp2Cases(session);
    }
    await session.post('Network.disable');
  } finally {
    session.disconnect();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().then(common.mustCall());
