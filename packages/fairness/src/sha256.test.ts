import { describe, expect, it } from 'vitest';

import { bytesToHex, hexToBytes, utf8ToBytes } from './hash.js';
import { nodeHashProvider } from './node.js';
import { hmacSha256, pureHashProvider, sha256 } from './sha256.js';
import { SeededPrng } from './test-support/seeded-prng.js';

const hashText = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

describe('portable SHA-256 (FIPS 180-4)', () => {
  it('matches the published vectors', () => {
    expect(hashText('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hashText('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hashText('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('matches the one-million-"a" vector (many blocks)', () => {
    expect(bytesToHex(sha256(new Uint8Array(1_000_000).fill(0x61)))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });
});

describe('portable HMAC-SHA256 (RFC 2104, vectors of RFC 4231)', () => {
  const cases = [
    {
      name: 'test case 1',
      key: '0b'.repeat(20),
      data: bytesToHex(utf8ToBytes('Hi There')),
      tag: 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    },
    {
      name: 'test case 2 (short key)',
      key: bytesToHex(utf8ToBytes('Jefe')),
      data: bytesToHex(utf8ToBytes('what do ya want for nothing?')),
      tag: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    },
    {
      name: 'test case 3',
      key: 'aa'.repeat(20),
      data: 'dd'.repeat(50),
      tag: '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe',
    },
    {
      name: 'test case 6 (key longer than one block)',
      key: 'aa'.repeat(131),
      data: bytesToHex(utf8ToBytes('Test Using Larger Than Block-Size Key - Hash Key First')),
      tag: '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
    },
  ];

  it.each(cases)('matches RFC 4231 $name', ({ key, data, tag }) => {
    expect(bytesToHex(hmacSha256(hexToBytes(key), hexToBytes(data)))).toBe(tag);
  });
});

describe('hash providers', () => {
  it('give byte-identical results in pure TypeScript and with node:crypto, for every length around block limits', () => {
    const prng = new SeededPrng(20261128);
    for (let length = 0; length <= 200; length += 1) {
      const data = prng.nextBytes(length);
      const key = prng.nextBytes(prng.nextInt(140));
      expect(bytesToHex(pureHashProvider.sha256(data))).toBe(bytesToHex(nodeHashProvider.sha256(data)));
      expect(bytesToHex(pureHashProvider.hmacSha256(key, data))).toBe(
        bytesToHex(nodeHashProvider.hmacSha256(key, data)),
      );
    }
  });
});

describe('hex helpers', () => {
  it('round-trip bytes and reject malformed input', () => {
    expect(bytesToHex(hexToBytes('00ff10AB'))).toBe('00ff10ab');
    expect(() => hexToBytes('abc')).toThrow('hexadecimal');
    expect(() => hexToBytes('zz')).toThrow('hexadecimal');
  });
});
