// main.ts から CommonJS で読み込む lib のクラスの形（require の結果に付ける型）。
// lib の .ts は module.exports で書き出すので、class に export を付けず、ここに呼び出し側の型を置く。

import type { Entry, World } from "./models.ts";

export type BoardLoad = { world: World; entries: Entry[]; relations: unknown[]; board: unknown; stories: unknown[] };

export type StoreApi = {
  dir: string;
  init(): Promise<void>;
  serial<T>(fn: () => T | Promise<T>): Promise<T>;
  load(): Promise<BoardLoad>;
  updateWorld(patch: Record<string, unknown>): Promise<World>;
  saveEntry(input: Record<string, unknown>): Promise<Entry>;
  saveAttribute(input: Record<string, unknown> | undefined): Promise<unknown>;
  saveAttributes(list: unknown): Promise<unknown>;
  deleteAttribute(id: unknown): Promise<unknown>;
  mergeAttribute(source: unknown, target: unknown): Promise<unknown>;
  saveAttributeViews(list: unknown): Promise<unknown>;
  moveEntry(id: string, which: string, pos: unknown): Promise<Entry>;
  deleteEntry(id: string): Promise<void>;
  saveStory(story: unknown): Promise<unknown>;
  deleteStory(id: string): Promise<void>;
  reorderStories(order: unknown): Promise<string[]>;
  saveRelations(list: Record<string, unknown>[] | undefined): Promise<unknown>;
  saveBoard(board: { items?: Record<string, unknown>[]; links?: Record<string, unknown>[] }): Promise<unknown>;
  saveDiagram(type: "maps" | "graphs", input: Record<string, unknown>): Promise<Record<string, unknown>>;
  deleteDiagram(type: "maps" | "graphs", id: string): Promise<void>;
  importEditedImage(bytes: unknown): Promise<string>;
  migrateStatus(plan: unknown): Promise<{ moved: number }>;
  importMapImage(src: string): Promise<unknown>;
  importImage(src: string): Promise<string>;
};

export type HistoryApi = {
  init(): Promise<void>;
  head(): Promise<string | null>;
  save(message: string): Promise<string | null>;
  changes(): Promise<{ file: string; state: string }[]>;
  log(depth?: number): Promise<{ oid: string; message: string; time: number; parent: string | null }[]>;
  diffFiles(oid: string): Promise<{ file: string; state: string }[]>;
  readAt(oid: string, filepath: string): Promise<string | null>;
  restore(oid: string, message: string): Promise<string | null>;
};

export type UpdaterApi = {
  supported: boolean;
  info(): Promise<{ current: string; supported: boolean; backup: string | null; kind?: string }>;
  check(): Promise<{ current: string; supported: boolean; kind: string; version?: string; notes?: string }>;
  download(): Promise<{ version: string }>;
  launchSwap(rollback?: boolean): Promise<void>;
};
