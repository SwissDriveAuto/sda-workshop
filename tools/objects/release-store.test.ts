/** The list of a bucket, with made-up answers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createS3Store } from 'your-map-your-rules/tools/storage';
import { listFromS3 } from './release-store.ts';

const file = (key: string, written = '2026-01-02T03:04:05.000Z'): string => `<Contents><Key>${key}</Key><LastModified>${written}</LastModified><Size>3</Size></Contents>`;
const list = (inside: string, more = '<IsTruncated>false</IsTruncated>'): string => `<?xml version="1.0"?>\n<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>drafts</Name><Prefix>waiting/</Prefix>${more}${inside}</ListBucketResult>`;

async function answered(status: number, body: string, after?: string) {
  const store = createS3Store({ endpoint: 'https://storage.example.test', region: 'x', bucket: 'drafts', accessKeyId: 'id', secretAccessKey: 'made-up-secret', forcePathStyle: true });
  const asked: string[] = [];
  const result = listFromS3({ ...store, bucketRequest: async (method, query) => (asked.push(`${method} ${query}`), new Response(body, { status })) }, 'waiting/', after);
  return { result: await result.catch((error: Error) => error.message), asked };
}

test('a page of the list, and where the next one starts', async () => {
  const first = await answered(200, list(file('waiting/a.zip') + file('waiting/b&amp;c&#x20;d'), '<IsTruncated>true</IsTruncated><NextContinuationToken>1+/a=</NextContinuationToken>'));
  const written = new Date('2026-01-02T03:04:05Z');
  assert.deepEqual(first.result, { files: [{ key: 'waiting/a.zip', written }, { key: 'waiting/b&c d', written }], next: '1+/a=' });
  assert.deepEqual(first.asked, ['GET list-type=2&prefix=waiting%2F']);
  const second = await answered(200, list(''), '1+/a=');
  assert.deepEqual(second, { result: { files: [] }, asked: ['GET list-type=2&prefix=waiting%2F&continuation-token=1%2B%2Fa%3D'] });
});

test('an answer that is no list is an error, and never an empty list', async () => {
  for (const body of ['', '<html></html>', list('', ''), list('', '<IsTruncated>true</IsTruncated>'), list('<Contents><Key>waiting/a</Key></Contents>'), list(file('')), list(file('waiting/a', 'yesterday'))]) {
    assert.equal((await answered(200, body)).result, 'LIST waiting/: the answer is not a list', body);
  }
  assert.equal((await answered(403, '<Error><Code>AccessDenied</Code><Message>the key id</Message></Error>')).result, 'LIST waiting/: HTTP 403 AccessDenied');
});
