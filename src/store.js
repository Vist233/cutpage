// Keeps the edit and its files in this browser, so that work goes on after the page was closed. One edit, and only one tab writes it.
const done = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const finished = (work) => new Promise((resolve, reject) => { work.oncomplete = () => resolve(); work.onabort = work.onerror = () => reject(work.error || new Error("storage")); });

// After a reload the old page may hold the lock for a moment longer, so it is asked for several times.
async function onlyTab() {
  if (!navigator.locks) return true;
  for (let i = 0; i < 5; i++) {
    const got = await new Promise((tell) => { navigator.locks.request("cutpage", { ifAvailable: true }, (lock) => { tell(Boolean(lock)); return lock ? new Promise(() => {}) : undefined; }).catch(() => tell(true)); });
    if (got) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// Returns null when another tab is editing. Throws when the browser does not allow storage.
export async function openStore() {
  if (!(await onlyTab())) return null;
  const request = indexedDB.open("cutpage", 1);
  request.onupgradeneeded = () => { request.result.createObjectStore("files", { keyPath: "id" }); request.result.createObjectStore("project"); };
  const database = await done(request);
  const write = (name, action) => { const work = database.transaction(name, "readwrite"); action(name === "files" ? work.objectStore("files") : work.objectStore("project")); return finished(work); };
  return {
    async load() { const work = database.transaction(["files", "project"]); const [project, files] = await Promise.all([done(work.objectStore("project").get("now")), done(work.objectStore("files").getAll())]); return project && { project: JSON.parse(project), files }; },
    saveFile: (id, file) => write("files", (s) => s.put({ id, name: file.name, type: file.type, file })),
    saveProject: (text) => write("project", (s) => s.put(text, "now")),
    // The folder that was open last; it can be opened again after the person allows it. Without an argument it is read.
    folder: (handle) => (handle === undefined ? done(database.transaction("project").objectStore("project").get("folder")) : write("project", (s) => (handle ? s.put(handle, "folder") : s.delete("folder")))),
    clear() { const work = database.transaction(["files", "project"], "readwrite"); work.objectStore("files").clear(); work.objectStore("project").clear(); return finished(work); },
  };
}
