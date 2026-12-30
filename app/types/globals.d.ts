// Electron のメインと Node の CommonJS のファイルは、実行時に Node が型を落とすだけの .ts として置く。
// import 文を書くと ESM として扱われるため、読み込みは require、書き出しは module.exports を使う。

export {};
declare global {
  // 試験から require するモジュールの形。types/test-modules.d.ts が名前ごとに足す。
  interface OuipModuleTypes {}
  // require は呼び出し可能で、直接動かしたときの入口（require.main === module）を見分けるのに main を持つ。
  const require: {
    <K extends keyof OuipModuleTypes>(id: K): OuipModuleTypes[K];
    <T = unknown>(id: string): T;
    main?: unknown;
  };
  const module: { exports: unknown };
}
