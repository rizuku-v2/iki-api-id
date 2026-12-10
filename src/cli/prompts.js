import readline from "node:readline/promises";

export const ACTION = Object.freeze({
  CANCEL: Symbol("CANCEL"),
  BACK: Symbol("BACK"),
});

export class InteractiveSession {
  constructor() {
    this.rl = null;
    this.closed = true;
    this.exiting = false;
    this.onSigInt = () => {
      if (this.exiting) return;
      this.exiting = true;
      console.log("\n[Dibatalkan oleh pengguna - Ctrl+C]");
      this.close();
      process.exit(0);
    };
  }

  open() {
    if (this.rl && !this.closed) return;
    this.closed = false;
    this.exiting = false;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    process.on("SIGINT", this.onSigInt);
    this.rl.on("SIGINT", this.onSigInt);
    this.rl.on("close", () => {
      this.closed = true;
    });
  }

  suspend() {
    this.close();
  }

  resume() {
    this.open();
  }

  close() {
    if (this.closed && !this.rl) return;
    this.closed = true;
    process.off("SIGINT", this.onSigInt);
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
  }

  async ask(question, { allowBack = false, defaultValue = "", allowEmpty = false } = {}) {
    this.open();
    const hints = [];
    if (allowBack) hints.push("back=mundur");
    hints.push("0/batal=keluar");
    const suffix = defaultValue ? ` [${defaultValue}]` : "";
    const promptText = `${question}${suffix} (${hints.join(", ")}): `;

    try {
      const raw = await this.rl.question(promptText);
      const trimmed = raw.trim();
      const lower = trimmed.toLowerCase();

      if (lower === "0" || lower === "batal" || lower === "exit" || lower === "quit") {
        return ACTION.CANCEL;
      }
      if (allowBack && (lower === "back" || lower === "mundur" || lower === "b")) {
        return ACTION.BACK;
      }
      if (!trimmed) {
        if (defaultValue) return defaultValue;
        if (allowEmpty) return "";
      }
      return trimmed;
    } catch (err) {
      if (
        err &&
        (err.code === "ABORT_ERR" ||
          err.code === "ERR_USE_AFTER_CLOSE" ||
          err.name === "AbortError")
      ) {
        return ACTION.CANCEL;
      }
      throw err;
    }
  }

  async selectMenu(title, items, { allowBack = false } = {}) {
    console.log(`\n=== ${title} ===`);
    items.forEach((item, idx) => {
      console.log(`  ${idx + 1}. ${item.label}`);
    });
    if (allowBack) {
      console.log("  back. Kembali ke langkah sebelumnya");
    }
    console.log("  0. Batal / Keluar");

    while (true) {
      const answer = await this.ask("Pilih menu", { allowBack });
      if (answer === ACTION.CANCEL || answer === ACTION.BACK) {
        return answer;
      }
      const index = Number.parseInt(answer, 10) - 1;
      if (Number.isInteger(index) && index >= 0 && index < items.length) {
        return items[index].value;
      }
      console.log("Pilihan tidak valid. Masukkan angka yang tersedia.");
    }
  }
}
