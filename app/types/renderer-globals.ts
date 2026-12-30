// 画面（renderer）と preload で、ページのスクリプト同士が window に置くものの型。
// 通常スクリプト（module ではない）なので、import は type だけにする。

export type ThemeChoice = "auto" | "light" | "dark";
export type ThemeContrast = "auto" | "normal" | "more";
export type ThemeAccent = { accent: string; ink: string; on: string; soft: string };
export type ThemeBase = { id: string; name: string; dark: Record<string, string>; light: Record<string, string> };
export type ThemePreset = { id: string; name: string; dark: string; light: string };

export type OuipThemeApi = {
  read(): ThemeChoice;
  set(choice: string): string;
  readAccent(): string;
  setAccent(choice: string): string;
  readBase(): string;
  setBase(id: string): string;
  readContrast(): ThemeContrast;
  setContrast(v: string): string;
  contrast(a: string, b: string): number;
  contrastMode(): "normal" | "more";
  apply(): string;
  accentFor(choice: string, theme: string, baseId?: string): ThemeAccent | null;
  derive(input: string, theme: string, baseId?: string): string;
  baseOf(id: string): ThemeBase;
  CHOICES: string[];
  CONTRAST: string[];
  PRESETS: ThemePreset[];
  BASES: ThemeBase[];
  KEY: string;
  ACCENT_KEY: string;
  BASE_KEY: string;
  CONTRAST_KEY: string;
};

export type IconsApi = {
  icon(name: string): string;
  decorate(root: ParentNode): void;
  names: string[];
  NOTICE: string;
};

export type WriteQueueApi = {
  write<T>(task: () => Promise<T> | T, opts?: { key?: string | null }): Promise<T>;
  idle(): Promise<void>;
  error(key: string): unknown;
};

export type PreloadApi = {
  load(): Promise<unknown>;
  updateWorld(patch: Record<string, unknown>): Promise<unknown>;
  saveEntry(entry: Record<string, unknown>): Promise<unknown>;
  saveAttribute(attr: Record<string, unknown>): Promise<unknown>;
  saveAttributes(list: unknown): Promise<unknown>;
  deleteAttribute(id: string): Promise<unknown>;
  mergeAttribute(source: string, target: string): Promise<unknown>;
  saveAttributeViews(list: unknown): Promise<unknown>;
  moveEntry(id: string, which: string, pos: unknown): Promise<unknown>;
  deleteEntry(id: string): Promise<unknown>;
  saveStory(story: unknown): Promise<unknown>;
  deleteStory(id: string): Promise<unknown>;
  reorderStories(order: unknown): Promise<unknown>;
  saveRelations(list: unknown): Promise<unknown>;
  saveBoard(board: Record<string, unknown>): Promise<unknown>;
  exportBoardFile(): Promise<unknown>;
  exportSite(selection: unknown): Promise<unknown>;
  sheetDefaults(id: string): Promise<unknown>;
  previewSheet(id: string, options: unknown): Promise<unknown>;
  exportSheet(id: string, options: unknown): Promise<unknown>;
  slideDefaults(): Promise<unknown>;
  previewSlides(options: unknown): Promise<unknown>;
  exportSlides(options: unknown): Promise<unknown>;
  openBoardFile(): Promise<unknown>;
  importBoardSelection(token: string, choices: unknown): Promise<unknown>;
  closeBoardFile(token: string): Promise<unknown>;
  saveBoardPNG(bytes: Uint8Array): Promise<unknown>;
  saveDiagram(type: string, diagram: unknown): Promise<unknown>;
  readImage(rel: string): Promise<string>;
  deleteDiagram(type: string, id: string): Promise<unknown>;
  importEditedImage(bytes: Uint8Array): Promise<string>;
  changes(): Promise<number>;
  save(message: string): Promise<unknown>;
  migrateStatus(plan: unknown): Promise<unknown>;
  log(): Promise<unknown[]>;
  diffFiles(oid: string): Promise<unknown[]>;
  readAt(oid: string, file: string): Promise<string | null>;
  restore(oid: string, label: string): Promise<unknown>;
  pickMapImage(): Promise<unknown>;
  pickCharacterImage(): Promise<string | null>;
  pickImage(): Promise<string | null>;
  openDataDir(): Promise<unknown>;
  devMode(): Promise<boolean>;
  devDataInfo(): Promise<{ available: boolean; current: string }>;
  devDataSelection(value: string): Promise<unknown>;
  devResetSample(): Promise<boolean>;
  updateInfo(): Promise<unknown>;
  startupUpdate(): Promise<unknown>;
  checkUpdate(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  applyUpdate(rollback?: boolean): Promise<unknown>;
  devReload(): Promise<void>;
  onDevChange(callback: (change: string) => void): () => void;
  onExportProgress(callback: (progress: unknown) => void): () => void;
  [key: string]: unknown;
};

declare global {
  interface Window {
    ouip: PreloadApi;
    OuipTheme: OuipThemeApi;
    Icons: IconsApi;
    WriteQueue: { new (): WriteQueueApi };
    [key: string]: unknown;
  }
}
