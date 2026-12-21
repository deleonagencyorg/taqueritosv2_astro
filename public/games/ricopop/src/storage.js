// localStorage protegido: em janela privada ou iframe bloqueado o jogo segue sem salvar.

export class Store {
  constructor(prefix, storage = null) {
    this.prefix = prefix;
    this.storage = storage;
    this.mem = new Map();
  }

  get(key, fallback = null) {
    const k = `${this.prefix}.${key}`;
    try {
      const raw = (this.storage || localStorage).getItem(k);
      if (raw == null) return this.mem.has(k) ? this.mem.get(k) : fallback;
      return JSON.parse(raw);
    } catch {
      return this.mem.has(k) ? this.mem.get(k) : fallback;
    }
  }

  set(key, value) {
    const k = `${this.prefix}.${key}`;
    this.mem.set(k, value);
    try {
      (this.storage || localStorage).setItem(k, JSON.stringify(value));
    } catch {
      // sem armazenamento: fica so na memoria
    }
  }

  remove(key) {
    const k = `${this.prefix}.${key}`;
    this.mem.delete(k);
    try {
      (this.storage || localStorage).removeItem(k);
    } catch {
      // ignorado
    }
  }
}
