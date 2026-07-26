import type { ProjectNotice } from "../model/types";

export class NoticeQueue {
  readonly #values: ProjectNotice[] = [];
  readonly #waiters: Array<(value: ProjectNotice | null) => void> = [];
  #closed = false;

  public push(value: ProjectNotice): void {
    if (this.#closed) {
      return;
    }
    const waiter = this.#waiters.shift();
    if (waiter === undefined) {
      this.#values.push(value);
    } else {
      waiter(value);
    }
  }

  public close(): void {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    for (const waiter of this.#waiters.splice(0)) {
      waiter(null);
    }
  }

  public async next(): Promise<ProjectNotice | null> {
    const value = this.#values.shift();
    if (value !== undefined) {
      return value;
    }
    if (this.#closed) {
      return null;
    }
    return await new Promise<ProjectNotice | null>((resolve) => {
      this.#waiters.push(resolve);
    });
  }
}

