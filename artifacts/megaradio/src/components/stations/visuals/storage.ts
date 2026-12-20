// Access can throw in private browsing. Both mobile stores already handle
// a rejected read/write and retain in-memory state for the current page.
export const visualStorage = {
  async getItem(key: string) { return window.localStorage.getItem(key); },
  async setItem(key: string, value: string) { window.localStorage.setItem(key, value); },
};
