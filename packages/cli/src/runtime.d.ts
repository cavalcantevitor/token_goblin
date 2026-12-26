declare interface Console {
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}
declare const console: Console;

declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code?: number): never;
};

interface ImportMeta {
  url: string;
}

declare module 'events' {
  export class EventEmitter<T extends Record<string, unknown[]> = Record<string, unknown[]>> {
    on<K extends keyof T>(event: K, listener: (...args: T[K]) => void): this;
    off<K extends keyof T>(event: K, listener: (...args: T[K]) => void): this;
    emit<K extends keyof T>(event: K, ...args: T[K]): boolean;
  }
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
  export function readFileSync(path: string, encoding: 'utf-8'): string;
  export function writeFileSync(path: string, data: string, encoding: 'utf-8'): void;
}

declare module 'node:path' {
  const path: {
    resolve(...paths: string[]): string;
    join(...paths: string[]): string;
    dirname(p: string): string;
    basename(p: string): string;
  };
  export default path;
}

declare module 'node:os' {
  export function homedir(): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string;
}

declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args?: readonly string[],
    options?: { cwd?: string; stdio?: unknown },
  ): unknown;
}
