"use strict";
// app.ts が先に読み込まれ、画面のグローバル（$・esc・toast）を置く。ここでは名前だけを型で宣言する。
declare const $: (id: string) => HTMLElement | null;
declare const esc: (value: unknown) => string;
declare const toast: (message: string) => void;
type UpdateInfo = {
  kind: string; version?: string; current?: string; notes?: string; backup?: string | null;
  supported?: boolean; error?: string;
};
type UpdatesDeps = {
  document: Document;
  api: Record<string, (...args: unknown[]) => Promise<unknown>>;
  $: (id: string) => HTMLElement | null;
  esc: (value: unknown) => string;
  toast: (message: string) => void;
};
type UpdatesApi = {
  notice(info: UpdateInfo): void;
  startup(client?: UpdatesDeps['api']): Promise<void>;
  panel(info: UpdateInfo, message?: string): void;
};
export type UpdatesFactory = { createUpdatesUI(deps: UpdatesDeps): UpdatesApi };
(function (root: Record<string, unknown>, factory: () => UpdatesFactory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UpdatesUI = api.createUpdatesUI({ document, api: root.ouip as UpdatesDeps['api'], $, esc, toast });
})(typeof globalThis !== 'undefined' ? globalThis : undefined as unknown as Record<string, unknown>, function (): UpdatesFactory {
  function createUpdatesUI({ document, api, $, esc, toast }: UpdatesDeps): UpdatesApi {
    let updateState: UpdateInfo | null = null;
    let updateBusy = false;
    const updateMessage = (info: UpdateInfo): string => ({ available: `v${info.version} に更新できます。`, ready: "検証済みです。更新して再起動できます。", current: "最新の正式版です。", unpublished: "配布リリースはまだ公開されていません。", unsupported: "開発版・ソース起動では更新を適用しません。配布版で利用できます。" } as Record<string, string>)[info.kind] || "GitHubの正式リリースを確認します。";
    const editorBusy = (): boolean => !!document.querySelector?.("#drawer:not([hidden]) #ef, #veil:not([hidden]) #memo-ed");
    const EDITOR_OPEN = "編集を OK かキャンセルで終えてください。";
    function setStatus(text: string): void {
      const status = $("update-status");
      if (status) status.textContent = text;
      else toast(text);
    }
    function updateNotice(info: UpdateInfo): void {
      updateState = info;
      const card = $("update-notice")!, available = info.kind === "available" || info.kind === "ready";
      const button = $("update-btn")!;
      button.classList.toggle("update-available", available);
      (button.querySelector(".label") || button).textContent = available ? "アプリの更新あり" : "アプリの更新";
      button.setAttribute("aria-label", available ? `更新：v${info.version} が利用できます` : "アプリの更新");
      if (!available && info.kind !== "error") { card.hidden = true; return; }
      // Release text stays plain text; never render remote Markdown/HTML.
      const lines = String(info.notes || "").split(/\r?\n/).filter((line) => /^[-*] /.test(line)).slice(0, 3).map((line) => line.slice(2).slice(0, 150));
      card.classList.toggle("update-notice-error", !available);
      card.innerHTML = available
        ? `<div class="update-notice-copy"><h2><img class="update-notice-mark" src="app-icon.svg" alt="" width="20" height="20" draggable="false">新しいOuiPがあります</h2><p class="update-versions">v${esc(info.current)} <span aria-label="から">→</span> <strong>v${esc(info.version)}</strong></p>${lines.length ? `<ul>${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : `<p>更新内容を確認してから更新できます。</p>`}<p class="small muted">更新内容を確かめてから、1回の操作でダウンロード・検証・バックアップ・再起動まで進みます。</p></div><div class="update-notice-actions"><button type="button" class="b primary" data-update-open>更新内容を見る</button><button type="button" class="b quiet" data-update-dismiss>あとで</button></div>`
        : `<div class="update-notice-copy"><h2>更新を確認できませんでした</h2><p class="small muted">作業はそのまま続けられます。通信を確認して、再度お試しください。</p></div><div class="update-notice-actions"><button type="button" class="b" data-update-retry>再確認</button><button type="button" class="b quiet" data-update-dismiss>閉じる</button></div>`;
      card.hidden = false;
    }
    async function startupUpdateNotice(client: UpdatesDeps['api'] = api): Promise<void> {
      try { updateNotice(await client.startupUpdate() as UpdateInfo); }
      catch (error) { updateNotice({ kind: "error", error: String((error as Error).message || error) }); }
    }
    function updatePanel(info: UpdateInfo, message = ""): void {
      updateState = info;
      const canUpdate = info.supported && info.kind === "available";
      const canApply = info.supported && info.kind === "ready";
      const status = message || (!info.supported ? updateMessage({ kind: "unsupported" }) : updateMessage(info));
      $("viewer")!.innerHTML = `<div class="vh"><h3 id="vt">アプリの更新</h3><button class="b quiet icon-btn" data-vclose data-icon="close" aria-label="閉じる" title="閉じる"></button></div><p>現在のバージョン：${esc(info.current)}</p><p id="update-status">${esc(status)}</p>${info.notes ? `<pre class="release-notes">${esc(info.notes)}</pre>` : ""}<div class="row modal-actions">${canUpdate ? `<button class="b primary" data-update-now>v${esc(info.version)} に更新して再起動</button>` : ""}${canApply ? `<button class="b primary" data-update-apply>更新して再起動</button>` : ""}${info.supported && !canUpdate && !canApply ? `<button class="b sm" data-update-check>更新を確認</button>` : ""}${info.backup && info.supported ? `<button class="b quiet sm" data-update-rollback>v${esc(info.backup)} に戻して再起動</button>` : ""}</div><p class="small muted">更新前にデータを履歴と別のフォルダーへ保存し、アプリ本体だけを入れ替えます。ダウンロード・検証・再起動は自動です。旧版は1世代残します。データの保存先は変わりません。</p>`;
      const icons = (globalThis as { Icons?: { decorate?: (root: ParentNode) => void } }).Icons;
      if (icons?.decorate) icons.decorate($("viewer")!);
      $("veil")!.hidden = false;
    }
    // ダウンロードから再起動までを1回の操作で進める。途中で編集画面が開いたら、
    // 適用の直前で止めて内容の確定を促す（ダウンロード済みの状態は残る）。
    async function startUpdate(): Promise<void> {
      if (editorBusy()) { setStatus(EDITOR_OPEN); return; }
      const info = updateState || await api.updateInfo() as UpdateInfo;
      updatePanel({ ...info, kind: "available" }, "ダウンロード・検証中…（通信は最大3分、ZIP展開は最大4分）");
      const downloaded = await api.downloadUpdate() as Record<string, unknown>;
      const ready: UpdateInfo = { ...info, ...(downloaded as UpdateInfo), kind: "ready" };
      if (editorBusy()) { updatePanel(ready, EDITOR_OPEN); return; }
      updatePanel(ready, "データをバックアップして再起動します…");
      await api.applyUpdate(false);
    }
    async function applyUpdate(rollback: boolean): Promise<void> {
      if (editorBusy()) { setStatus(EDITOR_OPEN); return; }
      setStatus(rollback ? "データをバックアップして旧版へ戻します…" : "データをバックアップして再起動します…");
      await api.applyUpdate(rollback);
    }
    document.addEventListener("click", async (ev) => {
      const b = (ev.target as Element | null)?.closest?.("button") as HTMLButtonElement | null; if (!b) return;
      const d = b.dataset;
      if (b.id !== "update-btn" && !Object.keys(d).some((k) => k.startsWith("update"))) return;
      if ("updateDismiss" in d) {
        $("update-notice")!.hidden = true;
        $("update-btn")!.focus();
        return;
      }
      if (updateBusy) return;
      updateBusy = true;
      b.disabled = true;
      try {
        if (b.id === "update-btn" || "updateOpen" in d) {
          const info = await api.updateInfo() as UpdateInfo;
          updatePanel(info);
          $("update-notice")!.hidden = true;
          $("viewer")!.querySelector("button")!.focus();
        } else if ("updateRetry" in d) {
          updateNotice(await api.checkUpdate() as UpdateInfo);
        }
        else if ("updateCheck" in d) {
          $("update-status")!.textContent = "確認中…";
          const info = await api.checkUpdate() as UpdateInfo;
          updateNotice(info);
          $("update-notice")!.hidden = true;
          updatePanel(info);
        } else if ("updateNow" in d) {
          await startUpdate();
        } else if ("updateApply" in d) {
          await applyUpdate(false);
        } else if ("updateRollback" in d) {
          await applyUpdate(true);
        }
      } catch (e) {
        const message = String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
        if ("updateRetry" in d) updateNotice({ kind: "error", error: message });
        else if ($("update-status")) $("update-status")!.textContent = message;
        else toast(message.includes("No handler registered") ? "更新機能を使うにはアプリを開き直してください" : message);
      } finally { updateBusy = false; if (b.isConnected) b.disabled = false; }
    });
    void startupUpdateNotice();
    return { notice: updateNotice, startup: startupUpdateNotice, panel: updatePanel };
  }
  return { createUpdatesUI };
});
