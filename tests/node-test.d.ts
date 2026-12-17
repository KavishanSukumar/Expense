declare module 'node:test' {
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  interface AssertStrict {
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    ok(value: unknown, message?: string): asserts value;
    throws(fn: () => unknown, message?: string): void;
    rejects(fn: () => Promise<unknown>, error?: RegExp | string): Promise<void>;
  }
  const assert: AssertStrict;
  export default assert;
}

declare module 'node:crypto' {
  export function randomBytes(size: number): Uint8Array;
  export function createHash(algorithm: string): {
    update(data: string): { digest(encoding: 'hex'): string };
  };
}

declare module 'node:module' {
  const Module: {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  export default Module;
}

declare module 'react-native';

declare function require(id: string): any;
