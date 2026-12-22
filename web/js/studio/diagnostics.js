// gcc / as / ld のログから問題（ファイル・行・列・重大度・メッセージ）を取り出す
const LINE_RE = /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note|Error|Warning):\s*(.*)$/;
// ld: "main.o: in function `main':" の次行 "main.c:(.text+0x1c): undefined reference to `foo'"
const LD_RE = /^(?:.*?ld(?:\.exe)?: )?(.+?):\(\.[^)]*\): (.*)$/;

export function parseDiagnostics(log) {
  const out = [];
  for (const raw of log.split('\n')) {
    const line = raw.replace(/\/work\//g, '');
    let m = LINE_RE.exec(line);
    if (m) {
      const sev = m[4].toLowerCase().includes('error') ? 'error' : m[4].toLowerCase();
      out.push({ file: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : 1, severity: sev, message: m[5] });
      continue;
    }
    m = LD_RE.exec(line);
    if (m && /undefined reference|multiple definition|relocation/.test(m[2])) {
      out.push({ file: m[1].replace(/\.o$/, '.c'), line: 0, column: 1, severity: 'error', message: m[2] });
    }
  }
  return out;
}
