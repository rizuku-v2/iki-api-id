const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 99,
};

const COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
};

function supportsColor() {
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
}

function paint(text, color) {
  if (!supportsColor() || !COLORS[color]) return text;
  return `${COLORS[color]}${text}${COLORS.reset}`;
}

function safeSerialize(meta) {
  try {
    return JSON.stringify(meta);
  } catch {
    return String(meta);
  }
}

// Injeksi log: nama sekolah upstream bisa memuat newline (\n baris palsu di
// console/file) atau ANSI escape (pewarnaan terminal / OSC). Pesan log harus
// satu baris polos: kupas sekuens ESC lalu lipat CR/LF jadi spasi.
function sanitizeLogText(value) {
  return String(value ?? "")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\x1b[@-Z\\-_]/g, "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/[\r\n]+/g, " ");
}

export class Logger {
  constructor(options = {}) {
    this.scope = options.scope || "iki-api";
    this.level = LEVELS[options.level] ?? LEVELS.info;
  }

  setLevel(levelName) {
    if (LEVELS[levelName] !== undefined) {
      this.level = LEVELS[levelName];
    }
  }

  child(scope) {
    return new Logger({
      scope: `${this.scope}:${scope}`,
      level: Object.keys(LEVELS).find((k) => LEVELS[k] === this.level) || "info",
    });
  }

  format(tag, color, message, meta) {
    const time = new Date().toISOString().slice(11, 19);
    const prefix = `${paint(time, "dim")} ${paint(tag.padEnd(5), color)} ${paint(`[${this.scope}]`, "dim")}`;
    const suffix = meta !== undefined ? ` ${sanitizeLogText(safeSerialize(meta))}` : "";
    return `${prefix} ${sanitizeLogText(message)}${suffix}`;
  }

  debug(message, meta) {
    if (this.level <= LEVELS.debug) {
      console.log(this.format("DEBUG", "cyan", message, meta));
    }
  }

  info(message, meta) {
    if (this.level <= LEVELS.info) {
      console.log(this.format("INFO", "green", message, meta));
    }
  }

  warn(message, meta) {
    if (this.level <= LEVELS.warn) {
      console.warn(this.format("WARN", "yellow", message, meta));
    }
  }

  error(message, meta) {
    if (this.level <= LEVELS.error) {
      console.error(this.format("ERROR", "red", message, meta));
    }
  }
}

export function createLogger(scope = "iki-api", level = process.env.IKI_LOG_LEVEL || "info") {
  return new Logger({ scope, level: String(level).toLowerCase() });
}
