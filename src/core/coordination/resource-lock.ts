export class ResourceLockManager {
  readonly #tails = new Map<string, Promise<void>>();

  public async withResources<T>(
    resources: readonly string[],
    work: () => Promise<T>,
  ): Promise<T> {
    const unique = [...new Set(resources)].sort((left, right) =>
      left.localeCompare(right),
    );
    const releases: Array<() => void> = [];
    for (const resource of unique) {
      const previous = this.#tails.get(resource) ?? Promise.resolve();
      let release = (): void => undefined;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      const tail = previous.then(() => next);
      this.#tails.set(resource, tail);
      await previous;
      releases.push(() => {
        release();
        if (this.#tails.get(resource) === tail) {
          this.#tails.delete(resource);
        }
      });
    }
    try {
      return await work();
    } finally {
      for (const release of releases.toReversed()) {
        release();
      }
    }
  }
}

