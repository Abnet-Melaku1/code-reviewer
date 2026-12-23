import { expect, it } from 'vitest';
import { isValidSignature } from './signature.js';

it("accepts GitHub's documented example and nothing else", () => {
  const secret = "It's a Secret to Everybody";
  const good = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';
  const body = Buffer.from('Hello, World!');
  expect(isValidSignature(secret, good, body)).toBe(true);
  expect(isValidSignature('other', good, body)).toBe(false);
  expect(isValidSignature(secret, good, Buffer.from('Hello, World?'))).toBe(false);
  expect(isValidSignature(secret, undefined, body)).toBe(false);
  expect(isValidSignature(secret, 'sha256=é', body)).toBe(false);
});
