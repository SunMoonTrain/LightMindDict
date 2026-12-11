import { Clipboard, launchCommand, LaunchType, showHUD } from "@raycast/api";
import { readSelection } from "./lib/selection";

const PREVIEW_LEN = 40;

async function safeClipboard(): Promise<string> {
  try {
    return ((await Clipboard.readText()) ?? "").trim();
  } catch {
    return "";
  }
}

function preview(text: string): string {
  return text.length > PREVIEW_LEN ? `${text.slice(0, PREVIEW_LEN)}…` : text;
}

export default async function LookupSelection() {
  // 顺序：Raycast getSelectedText → 模拟 Ctrl+C（Windows）→ 剪贴板
  const sel = await readSelection();
  let text = sel?.text ?? "";
  let from = sel?.from === "keystroke" ? "划词·复制" : "划词";
  if (!text) {
    text = await safeClipboard();
    from = "⚠ 剪贴板";
  }

  if (!text) {
    await showHUD("没选中文本，剪贴板也空");
    return;
  }

  // 显式告诉用户抓到了什么。"⚠ 剪贴板"表示两种取词方式都失败、
  // 回退到了剪贴板旧内容——请确认是不是想查的。
  await showHUD(`${from} → ${preview(text)}`);

  await launchCommand({
    name: "translate",
    type: LaunchType.UserInitiated,
    context: { query: text },
  });
}
