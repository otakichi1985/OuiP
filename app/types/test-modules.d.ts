// 試験の .ts が require する Node の組み込みの型。
export {};
declare global {
  interface OuipModuleTypes {
    "node:test": typeof import("node:test");
    "node:assert": typeof import("node:assert");
    "node:assert/strict": typeof import("node:assert/strict");
    "node:fs": typeof import("node:fs");
    "node:fs/promises": typeof import("node:fs/promises");
    "node:path": typeof import("node:path");
    "node:os": typeof import("node:os");
    "node:crypto": typeof import("node:crypto");
    "node:child_process": typeof import("node:child_process");
    "node:events": typeof import("node:events");
    "node:module": typeof import("node:module");
    "node:util": typeof import("node:util");
    "node:vm": typeof import("node:vm");
    "node:zlib": typeof import("node:zlib");
  }
}