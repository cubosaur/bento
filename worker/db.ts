/* What the Worker uses of the database (D1) and of the buckets (R2) of Cloudflare. Whatever else runs
 * the Worker brings these two (desktop/src-tauri/src/local). */

export interface D1Stmt {
  bind(...values: unknown[]): D1Stmt;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface D1 {
  prepare(sql: string): D1Stmt;
  batch(statements: D1Stmt[]): Promise<unknown[]>;
}
export interface R2Listed {
  objects: { key: string }[];
  truncated: boolean;
  cursor?: string;
}
export interface R2Object {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
  text(): Promise<string>;
}
export interface R2 {
  put(key: string, value: string | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2Object | null>;
  list(options?: { prefix?: string; cursor?: string }): Promise<R2Listed>;
  delete(keys: string | string[]): Promise<void>;
}
