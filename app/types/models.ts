// 保存するデータの形。renderer と lib と test で同じ名前を使う。

export type Field = { key: string; value: string | null; open: boolean; no?: number };
export type TagMap = Record<string, string[]>;
export type EntryImage = { image: string; caption?: string };
export type EntrySection = { title: string; text: string };
export type EntryStatistics = { blocks?: unknown[]; [key: string]: unknown };

export type Entry = {
  id: string;
  kind: string;
  name: string;
  desc: string;
  fields: Field[];
  tags: TagMap;
  image?: string | null;
  icon?: string | null;
  images?: EntryImage[];
  crops?: unknown;
  tagUnits?: Record<string, string>;
  tagPositions?: Record<string, string>;
  reading?: string;
  readingPlace?: string;
  sections?: EntrySection[];
  hue?: number;
  relPos?: [number, number] | null;
  geo?: [number, number] | null;
  organizationIds?: string[];
  stats?: unknown;
  statusSets?: unknown;
  statusHidden?: boolean;
  statusCardView?: string;
  year?: { n: number | null; label: string };
  refs?: string[];
  [key: string]: unknown;
};

export type Organization = { id: string; kind: "組織"; name: string; parentId: string | null; desc: string };

export type Diagram = {
  id: string;
  name: string;
  format?: string;
  image?: string | null;
  imageAdjust?: unknown;
  positions?: Record<string, [number, number]>;
  members?: string[];
  organizationIds?: string[];
  relations?: Relation[];
  grid?: unknown;
  gridSize?: number;
  groupDisplay?: string;
  lockedPins?: string[];
  items?: unknown[];
  links?: unknown[];
  [key: string]: unknown;
};

export type Relation = { id: string; a: string; b: string; label: string; style: string };

export type World = {
  schemaVersion: number;
  title: string;
  note: string;
  image: string | null;
  imageAdjust?: unknown;
  author?: string;
  readingPlace?: string;
  calendar: string;
  eras: { from: number; label: string }[];
  order: string[];
  nextOpenNo: number;
  map: { image: string | null; [key: string]: unknown };
  termTabs: unknown[];
  organizations: Organization[];
  statusConcepts: unknown[];
  statusEnabled: boolean;
  attributes: unknown[];
  attributeViews: unknown[];
  linkTemplates?: unknown;
  timeline?: { yearPosition: string; order: string[]; sortMode?: string };
  maps?: Diagram[];
  graphs?: Diagram[];
  storyOrder?: string[];
  [key: string]: unknown;
};

export type BoardItem = {
  id: string;
  type: string;
  ref?: string;
  text?: string;
  imageId?: string;
  imageMode?: string;
  x: number;
  y: number;
};

export type BoardLink = { id: string; from: string; to: string; label: string };
export type Board = { items: BoardItem[]; links: BoardLink[] };

export type Story = { id: string; [key: string]: unknown };
export type WorldData = { world: World; entries: Entry[]; relations: Relation[]; board: Board; stories: Story[]; changes?: number; dataDir?: string };
