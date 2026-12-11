import { Clipboard, getSelectedText } from "@raycast/api";
import { execFile } from "child_process";

// Raycast Windows beta 的 getSelectedText 在不少应用里读不到（返回空或抛错）。
// 兜底：自己模拟一次 Ctrl+C，读剪贴板，再把用户原来的剪贴板内容还回去。
//
// 先等 Shift / Ctrl / Alt / Win 全部松开再发 Ctrl+C——否则用户还按着
// 全局快捷键的修饰键（如 Alt+D 的 Alt），目标应用收到的是 Ctrl+Alt+C。
const COPY_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
$sig = '[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k); [DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'
$u = Add-Type -MemberDefinition $sig -Name K -Namespace LightMindDict -PassThru
$i = 0
while ($i -lt 40) {
  $down = $false
  foreach ($k in 0x10,0x11,0x12,0x5B,0x5C) { if ($u::GetAsyncKeyState($k) -band 0x8000) { $down = $true } }
  if (-not $down) { break }
  Start-Sleep -Milliseconds 25
  $i++
}
$u::keybd_event(0x11,0,0,[UIntPtr]::Zero)
$u::keybd_event(0x43,0,0,[UIntPtr]::Zero)
$u::keybd_event(0x43,0,2,[UIntPtr]::Zero)
$u::keybd_event(0x11,0,2,[UIntPtr]::Zero)
`;

const POLL_INTERVAL_MS = 30;
const POLL_TIMEOUT_MS = 800;

function sendCtrlC(): Promise<void> {
  const encoded = Buffer.from(COPY_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        encoded,
      ],
      { windowsHide: true, timeout: 5000 },
      (err) => (err ? reject(err) : resolve()),
    );
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toContent(c: Clipboard.ReadContent): Clipboard.Content | null {
  if (c.file) return { file: c.file };
  if (c.html) return { html: c.html, text: c.text };
  if (c.text) return { text: c.text };
  return null;
}

async function copyViaKeystroke(): Promise<string> {
  if (process.platform !== "win32") return "";

  let original: Clipboard.ReadContent | null = null;
  try {
    original = await Clipboard.read();
  } catch {
    original = null;
  }

  // 先清空，才能区分"复制成功"和"剪贴板里本来就是这段文字"
  await Clipboard.clear();
  let text = "";
  try {
    await sendCtrlC();
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      text = ((await Clipboard.readText()) ?? "").trim();
      if (text) break;
      await sleep(POLL_INTERVAL_MS);
    }
  } finally {
    const restore = original ? toContent(original) : null;
    if (restore) await Clipboard.copy(restore, { concealed: true });
  }
  return text;
}

export type SelectionSource = "selection" | "keystroke";

export async function readSelection(): Promise<{
  text: string;
  from: SelectionSource;
} | null> {
  const t0 = Date.now();
  try {
    const text = (await getSelectedText()).trim();
    console.log(`[selection] native ${Date.now() - t0}ms → "${text}"`);
    if (text) return { text, from: "selection" };
  } catch (e) {
    console.log(`[selection] native failed ${Date.now() - t0}ms: ${e}`);
  }
  const t1 = Date.now();
  try {
    const text = await copyViaKeystroke();
    console.log(`[selection] keystroke ${Date.now() - t1}ms → "${text}"`);
    if (text) return { text, from: "keystroke" };
  } catch (e) {
    console.log(`[selection] keystroke failed ${Date.now() - t1}ms: ${e}`);
  }
  return null;
}
